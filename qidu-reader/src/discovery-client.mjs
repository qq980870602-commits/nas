import {bookInfo, catalog, discoveryCategories, discover} from './source.mjs';

export const discoveryClient = {
  bookInfo: (source, book) => bookInfo(source, book),
  catalog: (source, book) => catalog(source, book),
  discoveryCategories: (source, options) => discoveryCategories(source, options),
  discover: (source, entry, page) => discover(source, entry, page)
};
