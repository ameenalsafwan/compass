import * as migration_20261221_070140_initial from './20261221_070140_initial';

export const migrations = [
  {
    up: migration_20261221_070140_initial.up,
    down: migration_20261221_070140_initial.down,
    name: '20261221_070140_initial'
  },
];
