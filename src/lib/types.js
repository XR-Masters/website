// The content type registry. One thing, one name (L9).
// The menu, the breadcrumb, the listing heading, the URL and the panel all read
// their labels from here. Nothing else is allowed to name a content type.

export const TYPES = {
  news: {
    key: 'news',
    singular: 'News',
    plural: 'News',
    menuLabel: 'News',
    listingTitle: 'News',
    listingLede: 'What we are building, showing and learning.',
    contentDir: 'news',
    urlBase: '/news/',
    listed: true,
    moreLabel: 'More from the blog'
  },
  projects: {
    key: 'projects',
    singular: 'Project',
    plural: 'Projects',
    menuLabel: 'Projects',
    listingTitle: 'Projects',
    listingLede: 'Work delivered for the brands and institutions we partner with.',
    contentDir: 'projects',
    urlBase: '/projects/',
    listed: true,
    moreLabel: 'More projects'
  },
  solutions: {
    key: 'solutions',
    singular: 'Solution',
    plural: 'Solutions',
    menuLabel: 'Solutions',
    listingTitle: 'Solutions',
    listingLede: 'The things we do, and what each one is for.',
    contentDir: 'solutions',
    urlBase: '/solutions/',
    listed: true,
    moreLabel: 'More solutions'
  },
  page: {
    key: 'page',
    singular: 'Page',
    plural: 'Pages',
    menuLabel: null,
    listingTitle: null,
    listingLede: null,
    contentDir: 'pages',
    urlBase: '/',
    listed: false,
    moreLabel: null
  }
};

/** Types that have a listing page and appear in generated lists. */
export const LISTED_TYPES = Object.values(TYPES).filter((t) => t.listed).map((t) => t.key);

export const TYPE_KEYS = Object.keys(TYPES);

export function getType(key) {
  const t = TYPES[key];
  if (!t) throw new Error(`Unknown content type: ${JSON.stringify(key)}`);
  return t;
}

export function isType(key) {
  return Object.prototype.hasOwnProperty.call(TYPES, key);
}

/** Sections a news item may be placed in (6.3). */
export const SECTIONS = ['featured', 'media', 'most-recent', 'customer-success'];
