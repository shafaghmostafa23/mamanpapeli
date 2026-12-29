const { parentPort } = require('node:worker_threads');
const bcrypt = require('bcryptjs');

parentPort.on('message', ({ password, hash }) => {
  try {
    parentPort.postMessage(bcrypt.compareSync(password, hash));
  } catch {
    parentPort.postMessage(false);
  }
});
