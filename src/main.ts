import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import 'katex/dist/katex.min.css';
import './ui/styles.css';
import { App } from './app/app';

if (!(await App.start())) {
  document.body.innerHTML =
    '<p style="color:#ccc;font-family:sans-serif;padding:2em">FIELDWORK needs WebGPU, which this browser does not provide. It runs in current versions of Chrome, Edge and Safari.</p>';
}
