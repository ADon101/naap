import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './theme-cloth.css';
import './theme-colors.css';

// A look being tried out, off by default: open the app as ".../?theme=cloth" to see it.
const theme = new URLSearchParams(location.search).get('theme');
if (theme) document.documentElement.dataset.theme = theme;
import { resetAll } from './flow/store.js';

// On this computer (npm run dev) every open starts fresh from the setup screens. The live site keeps its data.
if (import.meta.env.DEV) resetAll();

createRoot(document.getElementById('root')).render(<App />);
