import { MultiSceneMode } from '../multiScene';
import { FlightScene } from './flightScene';
import { COURSES } from './sim/flightModel';

export class RelativityMode extends MultiSceneMode {
  constructor() {
    super('relativity', 'Relativity', [
      { id: 'flight', title: 'Near light speed', presets: Object.keys(COURSES), open: (h) => new FlightScene(h) },
    ]);
  }
}
