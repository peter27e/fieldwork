import { MultiSceneMode } from '../multiScene';
import { FlightScene } from './flightScene';
import { HoleScene } from './holeScene';
import { MassesScene } from './massesScene';
import { COURSES } from './sim/flightModel';
import { HOLE_SETTINGS } from './sim/holeModel';
import { MASSES_SETTINGS } from './sim/massesModel';

export class RelativityMode extends MultiSceneMode {
  constructor() {
    super('relativity', 'Relativity', [
      { id: 'flight', title: 'Near light speed', presets: Object.keys(COURSES), open: (h) => new FlightScene(h) },
      { id: 'hole', title: 'Black hole', presets: Object.keys(HOLE_SETTINGS), open: (h) => new HoleScene(h) },
      { id: 'masses', title: 'Many masses', presets: Object.keys(MASSES_SETTINGS), open: (h) => new MassesScene(h) },
    ]);
  }
}
