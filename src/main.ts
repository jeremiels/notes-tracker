import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter/opsz.css';
import './components/app-shell';

registerSW({ immediate: true });
