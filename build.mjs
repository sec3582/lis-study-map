import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

const libraryGroupIds = [
  'library',
  'library-science',
  'information-science',
  'concepts',
  'integration',
  'data-science',
  'library-regulations',
];
const librarySubject = {
  id: 'library-information-science',
  title: '圖書資訊學',
  url: 'https://app.notion.com/p/3f6bb328bd3e809aad08c7ca6ff4e5c0',
};
const technicalSubject = {
  id: 'technical-service',
  title: '技術服務',
  url: 'https://app.notion.com/p/3f7bb328bd3e80ec9d26ebcd067cdeef',
};
const pageIdPattern = /^[0-9a-f]{32}$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const overviewNumbers = [1, 2, 3, 4, 5, 6];

function requireData(condition, message) {
  if (!condition) throw new Error(message);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireTextFields(record, fields, context) {
  requireData(isRecord(record), `${context} must be an object`);
  for (const field of fields) {
    const value = record[field];
    requireData(typeof value === 'string' && value.trim(), `${context}.${field} must contain text`);
  }
}

function indexById(records, pattern, context) {
  requireData(Array.isArray(records), `${context} must be an array`);
  const index = new Map();
  for (const record of records) {
    requireTextFields(record, ['id'], context);
    requireData(pattern.test(record.id), `Invalid ID in ${context}: ${record.id}`);
    requireData(!index.has(record.id), `Duplicate ID in ${context}: ${record.id}`);
    index.set(record.id, record);
  }
  return index;
}

async function readContent(name) {
  const path = new URL(`./content/${name}.json`, import.meta.url);
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read content/${name}.json: ${error.message}`, { cause: error });
  }
}

function validateExtra(item, context) {
  requireTextFields(item, ['type'], context);
  if (item.type === 'image') {
    requireTextFields(item, ['src', 'alt'], context);
    return;
  }

  requireData(item.type === 'table', `${context} has unsupported type ${item.type}`);
  const { headers, rows } = item;
  requireData(Array.isArray(headers) && headers.length > 0, `${context} needs table headers`);
  requireData(headers.every((header) => typeof header === 'string') && headers.some((header) => header.trim()),
    `${context} needs at least one labeled table header`);
  requireData(Array.isArray(rows) && rows.length > 0, `${context} needs table rows`);
  for (const row of rows) {
    requireData(Array.isArray(row) && row.length === headers.length,
      `${context} has a row that does not match its headers`);
    requireData(row.every((cell) => typeof cell === 'string') && row.some((cell) => cell.trim()),
      `${context} has an invalid table row`);
  }
}

function validateGroups(libraryGroups, technicalGroups) {
  requireData(Array.isArray(libraryGroups) && Array.isArray(technicalGroups) && technicalGroups.length > 0,
    'Both maps must contain groups');
  const groupIndex = indexById([...libraryGroups, ...technicalGroups], slugPattern, 'groups');
  const libraryIds = new Set(libraryGroups.map((group) => group.id));
  requireData(libraryIds.size === libraryGroupIds.length && libraryGroupIds.every((id) => libraryIds.has(id)),
    `Expected these library and information science groups: ${libraryGroupIds.join(', ')}`);
  for (const group of groupIndex.values()) {
    requireTextFields(group, ['title', 'question', 'summary'], `group ${group.id}`);
  }
  for (const group of technicalGroups) {
    requireTextFields(group, ['chapter'], `technical service group ${group.id}`);
  }
}

function validatePages(pages, pageSources) {
  const pageIndex = indexById(pages, pageIdPattern, 'pages');
  const subjectByPage = new Map();
  for (const { subject, pages: subjectPages } of pageSources) {
    const allowedGroups = new Set(subject.groupIds);
    for (const page of subjectPages) {
      requireData(allowedGroups.has(page.group), `Page ${page.id} has invalid group ${page.group} for ${subject.id}`);
      subjectByPage.set(page.id, subject.id);
    }
    const topicGroups = new Set(subjectPages.filter((page) => page.parentId === null).map((page) => page.group));
    for (const id of allowedGroups) {
      requireData(topicGroups.has(id), `Group ${id} must have at least one top-level topic`);
    }
  }

  const sectionIndexes = new Map();
  for (const page of pages) {
    const context = `page ${page.id}`;
    requireTextFields(page, ['title', 'shortTitle', 'url', 'guide'], context);
    requireData(page.url === `https://app.notion.com/p/${page.id}`, `${context} has an invalid Notion URL`);
    requireData(page.parentId === null || pageIndex.has(page.parentId), `${context} has a missing parent`);

    const sectionIndex = indexById(page.sections, slugPattern, `${context} sections`);
    requireData(sectionIndex.size > 0, `${context} has no reading sections`);
    sectionIndexes.set(page.id, sectionIndex);
    for (const section of page.sections) {
      const sectionContext = `${context} section ${section.id}`;
      requireTextFields(section, ['title', 'guide', 'quote'], sectionContext);
      if (section.extra === undefined) continue;
      requireData(Array.isArray(section.extra), `${sectionContext}.extra must be an array`);
      section.extra.forEach((extra, index) => validateExtra(extra, `${sectionContext}.extra[${index}]`));
    }
  }

  for (const page of pages) {
    const seen = new Set([page.id]);
    let ancestor = page;
    while (ancestor.parentId !== null) {
      ancestor = pageIndex.get(ancestor.parentId);
      requireData(!seen.has(ancestor.id), `Parent cycle at page ${ancestor.id}`);
      requireData(ancestor.group === page.group, `Page ${page.id} and ancestor ${ancestor.id} have different groups`);
      seen.add(ancestor.id);
    }
  }

  return { pageIndex, sectionIndexes, subjectByPage };
}

function validateRelations(relations, { pageIndex, sectionIndexes, subjectByPage }, technicalRelations) {
  indexById(relations, slugPattern, 'relations');
  const overviewGroups = new Set();
  const signatures = new Set();
  const technicalIds = new Set(technicalRelations.map((relation) => relation.id));
  for (const relation of relations) {
    const context = `relation ${relation.id}`;
    requireTextFields(relation, ['label', 'description'], context);
    requireData(['overview', 'sequence', 'related', 'cross-subject'].includes(relation.kind), `${context} has invalid kind`);
    requireData(['explicit', 'editorial'].includes(relation.evidence), `${context} has invalid evidence type`);

    const endpoints = [];
    for (const side of ['from', 'to']) {
      const anchor = relation[side];
      requireTextFields(anchor, ['pageId', 'sectionId'], `${context}.${side}`);
      requireData(sectionIndexes.get(anchor.pageId)?.has(anchor.sectionId),
        `${context}.${side} points to missing section ${anchor.pageId}/${anchor.sectionId}`);
      endpoints.push(`${anchor.pageId}/${anchor.sectionId}`);
    }
    requireData(endpoints[0] !== endpoints[1], `${context} points to the same section on both ends`);
    const fromSubject = subjectByPage.get(relation.from.pageId);
    const toSubject = subjectByPage.get(relation.to.pageId);
    if (relation.kind === 'cross-subject') {
      requireData(fromSubject !== toSubject, `${context} must connect different subjects`);
    } else {
      const expected = technicalIds.has(relation.id) ? technicalSubject.id : librarySubject.id;
      requireData(fromSubject === expected && toSubject === expected,
        `${context} must connect two pages in ${expected}`);
    }
    if (relation.kind === 'related' || relation.kind === 'cross-subject') endpoints.sort();
    const signature = JSON.stringify([relation.kind, relation.label.trim(), ...endpoints]);
    requireData(!signatures.has(signature), `${context} repeats another relationship`);
    signatures.add(signature);

    if (relation.kind === 'overview') {
      requireData(overviewNumbers.includes(relation.overviewGroup), `${context} has invalid overview group`);
      requireData(pageIndex.get(relation.from.pageId).group !== pageIndex.get(relation.to.pageId).group,
        `${context} is an overview and must connect different groups`);
      overviewGroups.add(relation.overviewGroup);
    } else {
      requireData(relation.overviewGroup === undefined, `${context} cannot declare an overview group`);
    }
  }
  requireData(overviewNumbers.every((number) => overviewGroups.has(number)),
    `Expected one or more overview links in each of the ${overviewNumbers.length} overview groups`);
}

function validateTechnicalOverview(overview, relations, pageIndex) {
  requireData(Array.isArray(overview) && overview.length === 4 && new Set(overview).size === overview.length,
    'The technical service map needs four unique overview relation IDs');
  for (const id of overview) {
    const relation = relations.find((candidate) => candidate.id === id);
    requireData(relation, `Missing technical service overview relation: ${id}`);
    requireData(pageIndex.get(relation.from.pageId).group !== pageIndex.get(relation.to.pageId).group,
      `Technical service overview relation ${id} must connect different groups`);
  }
}

async function build() {
  const [libraryFiles, technicalFiles, libraryMap, technicalMap, technicalLinks] = await Promise.all([
    Promise.all(['chapter-one', 'chapter-two', 'chapter-links'].map(readContent)),
    Promise.all(['technical-organization', 'technical-chinese', 'technical-western', 'technical-cataloging'].map(readContent)),
    readContent('map'),
    readContent('technical-map'),
    readContent('technical-links'),
  ]);
  requireData([...libraryFiles, ...technicalFiles].every(Array.isArray),
    'Each subject content file must contain an array of pages');
  requireData(isRecord(libraryMap) && Array.isArray(libraryMap.relations),
    'content/map.json must contain groups and relations');
  requireData(isRecord(technicalMap) && Array.isArray(technicalMap.relations),
    'content/technical-map.json must contain groups and relations');
  requireData(libraryMap.relations.every((link) => link?.kind !== 'cross-subject'),
    'Cross-subject relationships belong in content/technical-links.json');
  requireData(technicalMap.relations.every((link) => link?.kind === 'sequence' || link?.kind === 'related'),
    'Technical service map relations must be sequence or related links');
  requireData(Array.isArray(technicalLinks) && technicalLinks.every((link) => link?.kind === 'cross-subject'),
    'content/technical-links.json must contain an array of cross-subject relationships');
  validateGroups(libraryMap.groups, technicalMap.groups);
  const subjects = [
    { ...librarySubject, groupIds: libraryMap.groups.map((group) => group.id), overview: [] },
    { ...technicalSubject, groupIds: technicalMap.groups.map((group) => group.id), overview: technicalMap.overview },
  ];
  const pageSources = [
    { subject: subjects[0], pages: libraryFiles.flat() },
    { subject: subjects[1], pages: technicalFiles.flat() },
  ];
  const groups = [...libraryMap.groups, ...technicalMap.groups];
  const pages = pageSources.flatMap((source) => source.pages);
  const relations = [...libraryMap.relations, ...technicalMap.relations, ...technicalLinks];
  const pageIndexes = validatePages(pages, pageSources);
  validateRelations(relations, pageIndexes, technicalMap.relations);
  validateTechnicalOverview(technicalMap.overview, technicalMap.relations, pageIndexes.pageIndex);

  const outputDirectory = new URL('./dist/', import.meta.url);
  const outputFile = new URL('data.json', outputDirectory);
  const temporaryFile = new URL(`data.${process.pid}.tmp`, outputDirectory);
  await mkdir(outputDirectory, { recursive: true });
  try {
    await writeFile(temporaryFile, `${JSON.stringify({ subjects, groups, relations, pages })}\n`, 'utf8');
    await rename(temporaryFile, outputFile);
  } finally {
    await rm(temporaryFile, { force: true });
  }

  for (const { subject, pages: subjectPages } of pageSources) {
    const topicCount = subjectPages.filter((page) => page.parentId === null).length;
    console.log(`${subject.title}: ${subject.groupIds.length} groups, ${topicCount} topics, ${subjectPages.length - topicCount} subpages`);
  }
  const sectionCount = [...pageIndexes.sectionIndexes.values()].reduce((total, sections) => total + sections.size, 0);
  console.log(`Built dist/data.json with ${sectionCount} sections and ${relations.length} relationships, including ${technicalLinks.length} cross-subject links.`);
}

try {
  await build();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
