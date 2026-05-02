const { spawn } = require('child_process');
const { createServer } = require('vite');

async function start() {
  const server = await createServer({
    configFile: './vite.config.ts',
    mode: 'development'
  });

  await server.listen();

  console.log('Vite server started at http://localhost:5173/');

  const electron = spawn(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'electron:dev'],
    { stdio: 'inherit', shell: true }
  );

  electron.on('close', () => {
    server.close();
    process.exit();
  });
}

start();
