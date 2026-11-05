/* Every tool module registers itself on import. Add new feature modules here. */
import './core';

export * from './registry';

import './visuals';

import '../memory';

import '../t3service/tools';
