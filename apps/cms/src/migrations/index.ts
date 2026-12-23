import * as migration_20261222_094720_initial from './20261222_094720_initial';
import * as migration_20261222_161041_m11_design from './20261222_161041_m11_design';
import * as migration_20261223_103724_posts_topic from './20261223_103724_posts_topic';

export const migrations = [
  {
    up: migration_20261222_094720_initial.up,
    down: migration_20261222_094720_initial.down,
    name: '20261222_094720_initial',
  },
  {
    up: migration_20261222_161041_m11_design.up,
    down: migration_20261222_161041_m11_design.down,
    name: '20261222_161041_m11_design',
  },
  {
    up: migration_20261223_103724_posts_topic.up,
    down: migration_20261223_103724_posts_topic.down,
    name: '20261223_103724_posts_topic'
  },
];
