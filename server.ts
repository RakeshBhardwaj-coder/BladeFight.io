import { startServer } from './server/index.js';

startServer().catch((err) => {
  console.error('Failed to start Blade Fight server:', err);
  process.exit(1);
});
