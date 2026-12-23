import * as migration_20261222_094720_initial from './20261222_094720_initial';
import * as migration_20261222_161041_m11_design from './20261222_161041_m11_design';

export const migrations = [
  {
    up: migration_20261222_094720_initial.up,
    down: migration_20261222_094720_initial.down,
    name: '20261222_094720_initial',
  },
  {
    up: migration_20261222_161041_m11_design.up,
    down: migration_20261222_161041_m11_design.down,
    name: '20261222_161041_m11_design'
  },
];
