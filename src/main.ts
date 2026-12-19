import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter/opsz.css';
import { applyTheme } from './theme';
import './components/app-shell';

applyTheme();

registerSW({ immediate: true });
