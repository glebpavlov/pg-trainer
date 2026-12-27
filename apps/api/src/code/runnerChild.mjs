import vm from 'node:vm';
import util from 'node:util';

const RESULT_MARKER = '__PG_TRAINER_CODE_RESULT__';

function formatValue(value) {
  try {
    const text = util.inspect(value, {
      depth: 4,
      breakLength: 100,
      maxArrayLength: 30,
      maxStringLength: 200,
      compact: true,
    });
    return text.length > 500 ? `${text.slice(0, 499)}…` : text;
  } catch {
    return String(value);
  }
}

function clipMessage(text) {
  const single = String(text ?? '').replace(/\r/g, '');
  return single.length > 700 ? `${single.slice(0, 699)}…` : single;
}

function errorText(error) {
  if (error && typeof error === 'object') {
    if ('message' in error && error.message !== undefined) return String(error.message);
    if (typeof error.toString === 'function') return String(error);
  }
  if (typeof error === 'string') return error;
  return formatValue(error);
}

function tagOf(value) {
  return Object.prototype.toString.call(value);
}

function isObjectLike(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

function deepEqual(a, b, seen = new Map()) {
  if (Object.is(a, b)) return true;
  if (!isObjectLike(a) || !isObjectLike(b)) return false;
  if (typeof a === 'function' || typeof b === 'function') return false;

  const previous = seen.get(a);
  if (previous === b) return true;
  if (previous !== undefined && previous !== b) return false;
  seen.set(a, b);

  const tagA = tagOf(a);
  const tagB = tagOf(b);
  if (tagA !== tagB) return false;

  switch (tagA) {
    case '[object Date]':
      return Object.is(a.getTime(), b.getTime());
    case '[object RegExp]':
      return a.source === b.source && a.flags === b.flags;
    case '[object Number]':
    case '[object String]':
    case '[object Boolean]':
    case '[object BigInt]':
    case '[object Symbol]':
      return Object.is(a.valueOf(), b.valueOf());
    case '[object Error]':
      return a.name === b.name && a.message === b.message;
    case '[object Map]': {
      if (a.size !== b.size) return false;
      const entriesA = [...a.entries()];
      const entriesB = [...b.entries()];
      const used = new Set();
      for (const [keyA, valueA] of entriesA) {
        let found = false;
        for (let index = 0; index < entriesB.length; index += 1) {
          if (used.has(index)) continue;
          const [keyB, valueB] = entriesB[index];
          const nextSeen = new Map(seen);
          if (deepEqual(keyA, keyB, nextSeen) && deepEqual(valueA, valueB, nextSeen)) {
            used.add(index);
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
      return true;
    }
    case '[object Set]': {
      if (a.size !== b.size) return false;
      const valuesA = [...a.values()];
      const valuesB = [...b.values()];
      const used = new Set();
      for (const valueA of valuesA) {
        let found = false;
        for (let index = 0; index < valuesB.length; index += 1) {
          if (used.has(index)) continue;
          if (deepEqual(valueA, valuesB[index], new Map(seen))) {
            used.add(index);
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
      return true;
    }
    default:
      break;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      if (index in a !== index in b) return false;
      if (!deepEqual(a[index], b[index], seen)) return false;
    }
    return true;
  }

  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b)) return false;
    if (tagOf(a) !== tagOf(b) || a.byteLength !== b.byteLength) return false;
    const bytesA = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const bytesB = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    for (let index = 0; index < bytesA.length; index += 1) {
      if (bytesA[index] !== bytesB[index]) return false;
    }
    return true;
  }

  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let index = 0; index < keysA.length; index += 1) {
    if (keysA[index] !== keysB[index]) return false;
    if (!deepEqual(a[keysA[index]], b[keysB[index]], seen)) return false;
  }
  return true;
}

function assertionError(message) {
  const error = new Error(message);
  error.name = 'AssertionError';
  return error;
}

function matchesExpectedError(error, expected) {
  if (expected === undefined) return true;
  if (expected instanceof RegExp) return expected.test(String(error?.message ?? error));
  if (typeof expected === 'string') return String(error?.message ?? error).includes(expected);
  if (typeof expected === 'function') {
    try {
      if (error instanceof expected) return true;
    } catch {
      // Fall through to a custom checker/name comparison.
    }
    if (error && error.constructor && error.constructor.name === expected.name) return true;
    try {
      return Boolean(expected(error));
    } catch {
      return false;
    }
  }
  if (expected && typeof expected === 'object') {
    if (expected.name && error?.name !== expected.name) return false;
    if (expected.message instanceof RegExp) return expected.message.test(String(error?.message ?? ''));
    if (typeof expected.message === 'string') return String(error?.message ?? '').includes(expected.message);
    return true;
  }
  return false;
}

function createAssert() {
  const assert = (value, message) => {
    if (!value) {
      throw assertionError(message || `Expected a truthy value, got ${formatValue(value)}`);
    }
  };

  assert.ok = assert;
  assert.fail = (message) => {
    throw assertionError(message || 'Assertion failed');
  };
  assert.strictEqual = (actual, expected, message) => {
    if (!Object.is(actual, expected)) {
      throw assertionError(
        `${message ? `${message}: ` : ''}Expected ${formatValue(expected)} but got ${formatValue(actual)}`,
      );
    }
  };
  assert.equal = assert.strictEqual;
  assert.notStrictEqual = (actual, expected, message) => {
    if (Object.is(actual, expected)) {
      throw assertionError(
        `${message ? `${message}: ` : ''}Expected values to differ, both are ${formatValue(actual)}`,
      );
    }
  };
  assert.deepStrictEqual = (actual, expected, message) => {
    if (!deepEqual(actual, expected)) {
      throw assertionError(
        `${message ? `${message}: ` : ''}Expected ${formatValue(expected)} but got ${formatValue(actual)}`,
      );
    }
  };
  assert.deepEqual = assert.deepStrictEqual;
  assert.notDeepStrictEqual = (actual, expected, message) => {
    if (deepEqual(actual, expected)) {
      throw assertionError(
        `${message ? `${message}: ` : ''}Expected values to differ, both are ${formatValue(actual)}`,
      );
    }
  };
  assert.match = (value, pattern, message) => {
    if (!(pattern instanceof RegExp) || !pattern.test(String(value))) {
      throw assertionError(
        `${message ? `${message}: ` : ''}Expected ${formatValue(value)} to match ${formatValue(pattern)}`,
      );
    }
  };
  assert.throws = (fn, expected, message) => {
    if (typeof expected === 'string' && message === undefined) {
      message = expected;
      expected = undefined;
    }
    let thrown = false;
    let error;
    try {
      fn();
    } catch (caught) {
      thrown = true;
      error = caught;
    }
    if (!thrown) throw assertionError(message || 'Expected function to throw');
    if (!matchesExpectedError(error, expected)) {
      throw assertionError(
        message || `Thrown error ${formatValue(error)} did not match ${formatValue(expected)}`,
      );
    }
    return error;
  };
  assert.doesNotThrow = (fn, message) => {
    try {
      fn();
    } catch (error) {
      throw assertionError(
        `${message ? `${message}: ` : ''}Expected function not to throw, got ${formatValue(error)}`,
      );
    }
  };
  assert.rejects = async (fn, expected, message) => {
    if (typeof expected === 'string' && message === undefined) {
      message = expected;
      expected = undefined;
    }
    let rejected = false;
    let error;
    try {
      await (typeof fn === 'function' ? fn() : fn);
    } catch (caught) {
      rejected = true;
      error = caught;
    }
    if (!rejected) throw assertionError(message || 'Expected promise to reject');
    if (!matchesExpectedError(error, expected)) {
      throw assertionError(
        message || `Rejected error ${formatValue(error)} did not match ${formatValue(expected)}`,
      );
    }
    return error;
  };
  return assert;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function writeResult(payload) {
  process.stdout.write(`${RESULT_MARKER}${JSON.stringify(payload)}\n`);
}

let job;
try {
  job = JSON.parse(await readStdin());
} catch (error) {
  writeResult({ error: { kind: 'internal', details: `Invalid runner input: ${errorText(error)}` } });
  process.exit(0);
}

const testTimeoutMs = Number(job.testTimeoutMs) > 0 ? Number(job.testTimeoutMs) : 2500;
const syncTimeoutMs = Number(job.syncTimeoutMs) > 0 ? Number(job.syncTimeoutMs) : 1000;
const evalTimeoutMs = Number(job.evalTimeoutMs) > 0 ? Number(job.evalTimeoutMs) : 1000;
const assert = createAssert();

function createLogs() {
  const lines = [];
  const push = (prefix, args) => {
    if (lines.length >= 25) return;
    const text = args.map((arg) => formatValue(arg)).join(' ');
    const line = `${prefix}${text}`;
    lines.push(line.length > 400 ? `${line.slice(0, 399)}…` : line);
  };
  return {
    lines,
    console: {
      log: (...args) => push('', args),
      info: (...args) => push('', args),
      warn: (...args) => push('[warn] ', args),
      error: (...args) => push('[error] ', args),
      debug: (...args) => push('[debug] ', args),
    },
  };
}

function createTimerBag(asyncErrors) {
  const timeouts = new Set();
  const intervals = new Set();
  return {
    setTimeout(fn, ms, ...args) {
      const delay = Math.max(0, Number(ms) || 0);
      const handle = setTimeout(() => {
        timeouts.delete(handle);
        if (typeof fn === 'function') {
          try {
            fn(...args);
          } catch (error) {
            asyncErrors.push(error);
          }
        }
      }, Math.min(delay, 60_000));
      timeouts.add(handle);
      return handle;
    },
    clearTimeout(handle) {
      timeouts.delete(handle);
      clearTimeout(handle);
    },
    setInterval(fn, ms, ...args) {
      const delay = Math.max(1, Number(ms) || 1);
      const handle = setInterval(() => {
        if (typeof fn === 'function') {
          try {
            fn(...args);
          } catch (error) {
            asyncErrors.push(error);
          }
        }
      }, Math.min(delay, 60_000));
      intervals.add(handle);
      return handle;
    },
    clearInterval(handle) {
      intervals.delete(handle);
      clearInterval(handle);
    },
    clear() {
      for (const handle of timeouts) clearTimeout(handle);
      for (const handle of intervals) clearInterval(handle);
      timeouts.clear();
      intervals.clear();
    },
  };
}

function createTimerGlobals(timers, asyncErrors) {
  return {
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    queueMicrotask: (fn) => {
      if (typeof fn !== 'function') return;
      queueMicrotask(() => {
        try {
          fn();
        } catch (error) {
          asyncErrors.push(error);
        }
      });
    },
  };
}

function createCandidateContext(logs, timers, asyncErrors) {
  const module = { exports: {} };
  const sandbox = {
    console: logs.console,
    module,
    exports: module.exports,
    performance: { now: () => performance.now() },
    ...createTimerGlobals(timers, asyncErrors),
  };
  const context = vm.createContext(sandbox, {
    name: 'candidate',
    codeGeneration: { strings: false, wasm: false },
  });
  return { context, module };
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function normalizeThrown(error) {
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message);
  }
  return errorText(error);
}

function collect(source, asyncErrors, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!source || typeof source.subscribe !== 'function') {
      reject(new Error('collect() expects an Observable'));
      return;
    }
    const values = [];
    let finished = false;
    let subscription;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        subscription?.unsubscribe?.();
      } catch {
        // Ignore unsubscribe errors after a timeout.
      }
      reject(new Error('Timed out waiting for the Observable to complete'));
    }, timeoutMs);

    const finish = (callback) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      callback();
    };

    try {
      subscription = source.subscribe({
        next: (value) => {
          if (finished) return;
          values.push(value);
          if (values.length > 500) {
            finish(() => {
              try {
                subscription?.unsubscribe?.();
              } catch {
                // Ignore.
              }
              reject(new Error('The Observable emitted too many values'));
            });
          }
        },
        error: (error) => {
          finish(() => {
            if (asyncErrors.length > 0) {
              reject(new Error(normalizeThrown(asyncErrors[0])));
              return;
            }
            reject(error instanceof Error ? error : new Error(normalizeThrown(error)));
          });
        },
        complete: () => {
          finish(() => resolve(values));
        },
      });
      if (finished) {
        try {
          subscription?.unsubscribe?.();
        } catch {
          // Ignore.
        }
      }
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

async function runTest(test) {
  const logs = createLogs();
  const asyncErrors = [];
  const timers = createTimerBag(asyncErrors);
  const candidate = createCandidateContext(logs, timers, asyncErrors);

  try {
    const bundleScript = new vm.Script(job.bundle, { filename: 'solution.js' });
    bundleScript.runInContext(candidate.context, { timeout: evalTimeoutMs });
  } catch (error) {
    timers.clear();
    return { passed: false, message: clipMessage(errorText(error)), logs: logs.lines };
  }

  const exported = candidate.module.exports;
  const fn = exported && exported[job.entry];
  if (typeof fn !== 'function') {
    timers.clear();
    return { missingExport: true, passed: false, message: '', logs: logs.lines };
  }

  const testLogs = createLogs();
  const testTimers = createTimerBag(asyncErrors);
  const testSandbox = {
    assert,
    collect: (source) => collect(source, asyncErrors, testTimeoutMs),
    console: testLogs.console,
    ...createTimerGlobals(testTimers, asyncErrors),
    [job.entry]: (...args) => Reflect.apply(fn, exported, args),
  };
  const testContext = vm.createContext(testSandbox, {
    name: 'test',
    codeGeneration: { strings: false, wasm: false },
  });

  try {
    const testScript = new vm.Script(`(async () => {\n${test.code}\n})()`, {
      filename: 'test.js',
    });
    const result = testScript.runInContext(testContext, { timeout: syncTimeoutMs });
    await withTimeout(
      Promise.resolve(result),
      testTimeoutMs,
      `Test timed out after ${testTimeoutMs} ms`,
    );
    if (asyncErrors.length > 0) {
      return {
        passed: false,
        message: clipMessage(normalizeThrown(asyncErrors[0])),
        logs: logs.lines.concat(testLogs.lines),
      };
    }
    return { passed: true, message: '', logs: logs.lines.concat(testLogs.lines) };
  } catch (error) {
    return {
      passed: false,
      message: clipMessage(normalizeThrown(error)),
      logs: logs.lines.concat(testLogs.lines),
    };
  } finally {
    testTimers.clear();
    timers.clear();
  }
}

try {
  const tests = [];
  for (let index = 0; index < job.tests.length; index += 1) {
    const test = job.tests[index];
    const result = await runTest(test);
    if (result.missingExport) {
      writeResult({ error: { kind: 'missingExport', entry: job.entry } });
      process.exit(0);
    }
    tests.push({ index, passed: result.passed, message: result.message, logs: result.logs });
  }
  writeResult({ tests });
} catch (error) {
  writeResult({ error: { kind: 'internal', details: clipMessage(errorText(error)) } });
}
process.exit(0);
