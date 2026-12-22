import type { LearnChapter } from '../../ui/learnTypes';
import screen from './learn/screen.jpg';

export const START_CHAPTER: LearnChapter = {
  id: 'start',
  title: 'Start here',
  pages: [
    {
      id: 'idea',
      title: 'What this is',
      text: String.raw`Each circle on the main menu holds one equation, running live. You change something, and the equation answers at once. Nothing you see is a recording: every line, colour and number is worked out from the formula while you watch.

So you can learn it the way you learn a musical instrument: do something, look at what happens, do it again a little differently. The formula on the screen and the picture above it are always the same thing, said in two languages.

You do not need to know any of the maths first. These pages explain the words and the pictures. Read them in order, or jump to a subject on the left.

The pages about a subject have a small experiment with goals to reach, and questions to check yourself; **Reset answers** clears them so you can try again. A page you have finished gets a tick in the list. The button at its end opens the full scene.`,
    },
    {
      id: 'screen',
      title: 'What is on the screen',
      text: 'Every subject uses the same panels. The numbers in the picture match the list below it.',
      picture: {
        src: screen,
        alt: 'The whole screen in Vectors, with numbered panels',
        width: 1600,
        height: 900,
        markers: [
          { x: 2.1, y: 11.6, panel: '.rail', title: 'Things to place', text: 'Drag one into the scene, or press its number.' },
          { x: 62.5, y: 20, panel: '#gl', title: 'The scene', text: 'Drag empty space to turn it, scroll to zoom. Click an object to select it, drag to move it.' },
          { x: 27.5, y: 57.8, panel: '.formula', title: 'The equations', text: 'They describe what you see right now. Point at a symbol to light up its part of the scene. Drag an underlined number to change it.' },
          { x: 97.5, y: 11.7, panel: '.tabs-panel', title: 'Controls', text: 'Sliders for the selected object and what is shown. Presets are ready-made scenes, Challenges are small puzzles. In Vectors, "What if?" changes the constants of nature.' },
          { x: 97.5, y: 62.4, panel: '.diag', title: 'Checks', text: 'Values the laws say must agree or stay the same, such as energy. "Drift" is how far the computer is off. The panel warns you if that gets too big.' },
          { x: 97.5, y: 70.8, panel: '.legend', title: 'Legend', text: 'What each colour means, with numbers.' },
          { x: 59.4, y: 2.4, panel: '.badge', title: 'How far to trust it', text: 'EXACT: straight from the formula. NUMERICAL: calculated in small steps. APPROXIMATION: something is left out. ILLUSTRATION: only a drawing. Click it for details.' },
          { x: 56.8, y: 96.5, panel: '.timebar', title: 'Time', text: 'Pause (Space), one step, slower and faster, backwards (B) and start over (R).' },
          { x: 93.2, y: 4.6, panel: '.topbar .tool-row:last-child', title: 'Help', text: 'Values under the pointer, the equations, a longer explanation, the "How to use" steps and all keyboard shortcuts.' },
        ],
      },
    },
  ],
};
