import GUI from 'lil-gui';

export function createControls(state, ring, forge, actions) {
  const gui = new GUI({ title: 'Fire studio', width: 272 });
  gui.add(state, 'scene', ['Forge', 'Barrel', 'Torch']).listen().name('Scene').onChange(actions.setScene);
  gui.add(state, 'paused').listen().name('Paused (Space)');
  const fire = gui.addFolder('Fire rendering');
  fire.add(state, 'brightness', 0, 2.5, 0.01).name('Emission');
  fire.addColor(state, 'tint').name('Flame tint');
  fire.add(state, 'bloom', 0, 1.2, 0.005).name('Bloom');
  fire.add(state, 'smoke', 0, 3, 0.05).name('Smoke');
  fire.add(state, 'sparks', 0, 165, 1).name('Sparks');
  fire.add(state, 'light', 0, 2, 0.01).name('Firelight');
  const flow = gui.addFolder('Fluid motion').close();
  flow.add(state, 'width', 0.5, 1.5, 0.01).name('Source width');
  flow.add(state, 'rise', 70, 320, 1).name('Rise speed');
  flow.add(state, 'turbulence', 0, 700, 1).name('Turbulence');
  flow.add(state, 'curl', 0, 22, 0.1).name('Curl');
  flow.add(state, 'cooling', 0.1, 1.1, 0.01).name('Cooling');
  const sword = gui.addFolder('Enchanted blade');
  const f = forge.settings;
  sword.add(f, 'roomLight', 0, 1, 0.01).name('Room light');
  sword.add(f, 'cycle').listen().name('Auto quench');
  sword.add(f, 'x', -0.8, 1.8, 0.01).name('Left / right').listen().onChange(() => { f.cycle = false; });
  sword.add(f, 'tip', -0.75, 0.85, 0.01).name('Tip height').listen().onChange(() => { f.cycle = false; });
  sword.add(f, 'collision').name('Deflect fire');
  sword.add(f, 'fireReflection', 0, 3, 0.01).name('Fire reflection');
  const object = gui.addFolder('Ring object');
  const s = ring.settings;
  object.add(s, 'visible').name('Show ring').listen();
  object.add(s, 'collision').name('Deflect fire');
  object.add(s, 'fireReflection', 0, 3, 0.01).name('Fire reflection');
  object.add(s, 'sweep').name('Auto sweep').listen();
  object.add(s, 'speed', 0.2, 2, 0.05).name('Sweep speed');
  for (const [key, name, min, max, step] of [
    ['x', 'Left / right', -1, 1, 0.01], ['height', 'Height', 0.08, 1.55, 0.01],
    ['z', 'Depth', -0.8, 0.8, 0.01], ['tilt', 'Tilt', -90, 90, 1], ['roll', 'Roll', -90, 90, 1],
  ]) {
    object.add(s, key, min, max, step).name(name).decimals(step === 1 ? 0 : 2).listen().onChange(() => { s.sweep = false; });
  }
  const shape = object.addFolder('Size & finish').close();
  shape.add(s, 'radius', 0.18, 0.55, 0.005).name('Radius').onChange(() => ring.resize());
  shape.add(s, 'tube', 0.03, 0.15, 0.001).name('Tube thickness').onChange(() => ring.resize());
  shape.addColor(s, 'color').name('Metal color');
  shape.add(s, 'metalness', 0, 1, 0.01).name('Metalness');
  shape.add(s, 'reflection', 0, 3, 0.01).name('Environment');
  shape.add(s, 'roughness', 0.04, 1, 0.01).name('Roughness');
  const view = gui.addFolder('View');
  view.add(state, 'debug').name('Debug grid (D)').listen().onChange(actions.debug);
  view.add(state, 'locked').name('Lock plane (L)').listen().onChange(actions.lock);
  view.add(actions, 'camera').name('Reset camera');
  view.add(actions, 'replay').name('Replay torch');
  gui.add(actions, 'reset').name('Reset all');
  const help = document.createElement('div');
  help.className = 'guide';
  help.textContent = 'Drag the ring or torch to move it. Drag the background to orbit. Press H to hide controls.';
  const guide = help.textContent;
  gui.showScene = name => {
    const forging = name === 'Forge';
    sword.show(forging);
    object.show(!forging);
    help.textContent = forging ? 'Drag the sword over the coals, then lower it into the water on the right. H hides controls.' : guide;
  };
  gui.$children.append(help);
  if (innerWidth < 850) gui.close();
  return gui;
}
