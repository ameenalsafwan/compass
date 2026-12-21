import * as migration_20261221_070140_initial from './20261221_070140_initial';
import * as migration_20261221_071502_articles_status_published_at_index from './20261221_071502_articles_status_published_at_index';

export const migrations = [
  {
    up: migration_20261221_070140_initial.up,
    down: migration_20261221_070140_initial.down,
    name: '20261221_070140_initial'
  },
  {
    up: migration_20261221_071502_articles_status_published_at_index.up,
    down: migration_20261221_071502_articles_status_published_at_index.down,
    name: '20261221_071502_articles_status_published_at_index'
  },
];
