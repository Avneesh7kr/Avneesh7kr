'use strict';
// Administrative hierarchy of India as used by the Local Government Directory (LGD).
// Urban:  State > District > [City] > Nagar Nigam / Nagar Palika / Nagar Panchayat / Cantonment > [Zone] > Ward > Locality
// Rural:  State > District > Tehsil > Block > Gram Panchayat > Village > Locality
const TYPES = {
  STATE:           { label: 'State / UT',                         short: 'State',       children: ['DISTRICT'] },
  DISTRICT:        { label: 'District',                           short: 'District',    children: ['CITY', 'NAGAR_NIGAM', 'NAGAR_PALIKA', 'NAGAR_PANCHAYAT', 'CANTONMENT', 'TEHSIL', 'BLOCK'] },
  CITY:            { label: 'City',                               short: 'City',        children: ['NAGAR_NIGAM', 'NAGAR_PALIKA', 'NAGAR_PANCHAYAT', 'CANTONMENT', 'ZONE', 'WARD', 'LOCALITY'] },
  NAGAR_NIGAM:     { label: 'Nagar Nigam (Municipal Corporation)', short: 'Nagar Nigam', children: ['ZONE', 'WARD'] },
  NAGAR_PALIKA:    { label: 'Nagar Palika Parishad (Municipal Council)', short: 'Nagar Palika', children: ['ZONE', 'WARD'] },
  NAGAR_PANCHAYAT: { label: 'Nagar Panchayat',                    short: 'Nagar Panchayat', children: ['WARD'] },
  CANTONMENT:      { label: 'Cantonment Board',                   short: 'Cantonment',  children: ['WARD'] },
  ZONE:            { label: 'Zone',                               short: 'Zone',        children: ['WARD'] },
  WARD:            { label: 'Ward',                               short: 'Ward',        children: ['LOCALITY'] },
  TEHSIL:          { label: 'Tehsil / Taluka / Mandal',           short: 'Tehsil',      children: ['BLOCK', 'GRAM_PANCHAYAT', 'VILLAGE'] },
  BLOCK:           { label: 'Block (Development Block)',          short: 'Block',       children: ['GRAM_PANCHAYAT', 'VILLAGE'] },
  GRAM_PANCHAYAT:  { label: 'Gram Panchayat',                     short: 'Gram Panchayat', children: ['VILLAGE'] },
  VILLAGE:         { label: 'Village',                            short: 'Village',     children: ['LOCALITY'] },
  LOCALITY:        { label: 'Locality / Mohalla / Colony',        short: 'Locality',    children: [] },
};
const ROOT_TYPES = ['STATE'];
const TYPE_KEYS = Object.keys(TYPES);

function canContain(parentType, childType) {
  if (!parentType) return ROOT_TYPES.includes(childType);
  return (TYPES[parentType]?.children || []).includes(childType);
}

// Materialized paths look like "/12/340/5521/". Every descendant's path starts with the ancestor's path.
// The subtree of a path is the half-open string range [path, path-with-last-'/'-replaced-by-'0'),
// because '/' (0x2F) sorts immediately before '0' (0x30). This keeps subtree queries index-friendly.
function subtreeRange(path) {
  const p = path || '/';
  return [p, p.slice(0, -1) + '0'];
}

function isWithin(path, scopePath) {
  return typeof path === 'string' && path.startsWith(scopePath || '/');
}

module.exports = { TYPES, TYPE_KEYS, ROOT_TYPES, canContain, subtreeRange, isWithin };
