/** Load-time smoke test for plugin/client.js: build the factory, call apply, report the throw. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'plugin', 'client.js'), 'utf8');

const React = {
  createElement: () => null,
  useState: value => [value, () => {}],
  useEffect: () => {},
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useCallback: fn => fn,
  useSyncExternalStore: () => null,
  Component: class {},
  Fragment: 'fragment',
};

let plugin = null;
const fakeWindow = {
  __ModuleLoader__: {
    load: mod => {
      plugin = mod.factory(name => {
        if (name === 'react') return React;
        throw new Error('unexpected module: ' + name);
      });
    },
  },
  localStorage: { getItem: () => null, setItem: () => {} },
};

new Function('window', src)(fakeWindow);
if (!plugin) {
  console.log('FACTORY PRODUCED NOTHING');
  process.exit(1);
}
console.log('factory ok; plugin keys: ' + Object.keys(plugin).join(','));

const calls = [];
const ctx = {
  get: name => {
    calls.push('get:' + name);
    return undefined;
  },
  on: () => () => {},
  effect: fn => {
    calls.push('effect');
    try {
      const dispose = fn();
      if (typeof dispose === 'function') dispose();
    } catch (error) {
      console.log('EFFECT THREW: ' + (error && error.stack));
    }
  },
  slots: {
    inject: (key, callback) => {
      calls.push('inject:' + key);
      return callback();
    },
    register: (options, component) => {
      calls.push('register:' + (options && (options.key || options.id)));
      return () => {};
    },
  },
};

try {
  plugin.apply(ctx);
  console.log('APPLY OK');
  console.log('calls: ' + calls.join(' | '));
} catch (error) {
  console.log('APPLY THREW: ' + (error && error.stack));
}
