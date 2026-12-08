// Entrada da API no Vercel: a mesma aplicação Express do servidor local, como função.
// Localmente continua valendo `npm run dev` (src/server.js).
import { createApp } from '../src/app.js';

export default createApp();
