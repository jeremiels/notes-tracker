import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter';
import './components/app-shell';

registerSW({ immediate: true });
