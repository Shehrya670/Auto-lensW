/**
 * Starts the backend (nodemon) and frontend (CRA dev server) together from the
 * repository root with zero extra root dependencies.
 */
const { spawn } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

const services = [
    { name: 'backend', cwd: path.join(rootDir, 'backend'), cmd: 'npm run dev' },
    { name: 'frontend', cwd: path.join(rootDir, 'frontend'), cmd: 'npm start' },
];

const children = [];
let shuttingDown = false;

function prefixStream(stream, label, target) {
    let buffer = '';
    stream.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();
        for (const line of lines) {
            target.write(`[${label}] ${line}\n`);
        }
    });
    stream.on('end', () => {
        if (buffer) target.write(`[${label}] ${buffer}\n`);
    });
}

function killTree(child) {
    if (!child || child.killed || child.exitCode !== null) return;
    if (isWin) {
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    } else {
        child.kill('SIGTERM');
    }
}

function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) killTree(child);
    setTimeout(() => process.exit(exitCode), 300);
}

for (const svc of services) {
    const child = spawn(svc.cmd, {
        cwd: svc.cwd,
        shell: true,
        env: { ...process.env, FORCE_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    prefixStream(child.stdout, svc.name, process.stdout);
    prefixStream(child.stderr, svc.name, process.stderr);

    child.on('exit', (code) => {
        if (!shuttingDown) {
            console.error(`[${svc.name}] exited with code ${code ?? 0}; stopping all services.`);
            shutdown(code || 0);
        }
    });

    children.push(child);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
