import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import 'katex/dist/katex.min.css';
import './ui/styles.css';
import { App } from './app/app';

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

if (!hasWebGL2()) {
  document.body.innerHTML =
    '<p style="color:#ccc;font-family:sans-serif;padding:2em">FIELDWORK needs WebGL2, which this browser does not provide.</p>';
} else {
  new App();
}
