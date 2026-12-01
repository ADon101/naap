import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import { resetAll } from './flow/store.js';

// On this computer (npm run dev) every open starts fresh from the setup screens. The live site keeps its data.
if (import.meta.env.DEV) resetAll();

createRoot(document.getElementById('root')).render(<App />);
