#!/usr/bin/env node
/**
 * Development launcher:
 *   1. docker compose up -d --wait
 *   2. start API (tsx watch) and Angular dev server
 *   3. on Ctrl+C / SIGTERM / child crash: stop children and `docker compose down`
 *
 * The Postgres volume is kept between runs, so tasks and history survive restarts.
 */
import { spawn, spawnSync } from 'node:child_process';
import process from 'node:process';

const isWindows = process.platform === 'win32';
const npmCommand = isWindows ? 'npm.cmd' : 'npm';
const children = [];
let shuttingDown = false;

function log(message) {
  console.log(`\x1b[36m[dev]\x1b[0m ${message}`);
}

function runDockerSync(args) {
  const result = spawnSync('docker', ['compose', ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(' ')} exited with code ${result.status}`);
  }
}

function runDockerDown() {
  return new Promise((resolve) => {
    const child = spawn('docker', ['compose', 'down'], { stdio: 'inherit' });
    child.on('error', (error) => {
      console.error(`[dev] failed to stop Docker: ${error.message}`);
      resolve();
    });
    child.on('exit', () => resolve());
  });
}

function killTree(child, signal) {
  if (!child.pid || child.exitCode !== null) return;
  try {
    if (isWindows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-child.pid, signal);
    }
  } catch {
    try {
      child.kill(signal);
    } catch {
      // The process has already exited.
    }
  }
}

function startProcess(command, args, name) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? '1' },
    detached: !isWindows,
  });
  child.on('error', (error) => {
    console.error(`[dev] failed to start ${name}: ${error.message}`);
  });
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    console.error(`[dev] ${name} exited unexpectedly (${signal ?? code}). Stopping everything...`);
    void shutdown(typeof code === 'number' && code !== 0 ? code : 1);
  });
  children.push({ child, name });
  return child;
}

async function waitForChildren(ms) {
  const pending = children
    .map(({ child }) => child)
    .filter((child) => child.exitCode === null && child.signalCode === null);
  if (pending.length === 0) return;
  await Promise.race([
    Promise.all(
      pending.map(
        (child) =>
          new Promise((resolve) => {
            child.once('exit', resolve);
          }),
      ),
    ),
    new Promise((resolve) => setTimeout(resolve, ms)),
  ]);
}

async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('Останавливаем приложение и Docker…');

  for (const { child } of children) killTree(child, 'SIGTERM');
  await waitForChildren(3000);
  for (const { child } of children) {
    if (child.exitCode === null && child.signalCode === null) killTree(child, 'SIGKILL');
  }

  await runDockerDown();
  log('Готово. Данные Postgres сохранены в Docker volume.');
  process.exit(exitCode);
}

async function main() {
  log('Поднимаем PostgreSQL в Docker…');
  try {
    runDockerSync(['up', '-d', '--wait']);
  } catch (error) {
    console.error(`[dev] Could not start Docker: ${error.message}`);
    process.exit(1);
  }

  log('Запускаем API на http://127.0.0.1:3000 и Angular на http://127.0.0.1:4200');
  startProcess(npmCommand, ['run', 'dev', '-w', '@pg-trainer/api'], 'api');
  startProcess(npmCommand, ['run', 'start', '-w', '@pg-trainer/web'], 'web');
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));
process.on('SIGHUP', () => void shutdown(0));
process.on('uncaughtException', (error) => {
  console.error('[dev] uncaught exception:', error);
  void shutdown(1);
});
process.on('unhandledRejection', (error) => {
  console.error('[dev] unhandled rejection:', error);
  void shutdown(1);
});

await main();
