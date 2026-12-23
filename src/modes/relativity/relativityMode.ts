import { MultiSceneMode } from '../multiScene';
import { FlightScene } from './flightScene';
import { HoleScene } from './holeScene';
import { COURSES } from './sim/flightModel';
import { HOLE_SETTINGS } from './sim/holeModel';

export class RelativityMode extends MultiSceneMode {
  constructor() {
    super('relativity', 'Relativity', [
      { id: 'flight', title: 'Near light speed', presets: Object.keys(COURSES), open: (h) => new FlightScene(h) },
      { id: 'hole', title: 'Black hole', presets: Object.keys(HOLE_SETTINGS), open: (h) => new HoleScene(h) },
    ]);
  }
}
