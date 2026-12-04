import * as THREE from 'three';

/** Stable seed for paint and scenery so the same road looks the same on replay. */
export function hash(id) {
  let value = 2166136261;
  for (const character of String(id)) {
    value = Math.imul(value ^ character.charCodeAt(0), 16777619);
  }
  return value >>> 0;
}

/** Create small, shared textures without a network download. */
function paintTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function surfaceTexture() {
  const texture = paintTexture(64, 64, context => {
    const pixels = context.createImageData(64, 64);
    for (let i = 0; i < 4096; i += 1) {
      const shade = 218 + hash(i) % 38;
      pixels.data.set([shade, shade, shade, 255], i * 4);
    }
    context.putImageData(pixels, 0, 0);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function facadeTexture(floors, columns) {
  return paintTexture(128, 128, context => {
    const floorHeight = 108 / floors;
    const bayWidth = 128 / columns;
    const windowWidth = Math.round(bayWidth * 0.5);
    context.fillStyle = '#d5d0c6';
    context.fillRect(0, 0, 128, 128);
    for (let floor = 0; floor < floors; floor += 1) {
      const y = Math.round(5 + floor * floorHeight);
      const height = Math.round(floorHeight * 0.57);
      for (let bay = 0; bay < columns; bay += 1) {
        const x = Math.round((bay + 0.5) * bayWidth - windowWidth / 2);
        context.fillStyle = '#eae5d8';
        context.fillRect(x - 2, y - 2, windowWidth + 4, height + 4);
        context.fillStyle = (floor + bay) % 3 ? '#435b69' : '#647e8c';
        context.fillRect(x, y, windowWidth, height);
        context.fillStyle = '#9babb0';
        context.fillRect(x + Math.floor(windowWidth / 2), y, 1, height);
      }
    }
    context.fillStyle = '#99958c';
    context.fillRect(0, 0, 128, 3);
    context.fillRect(0, 116, 128, 12);
  });
}

/** Find the nearest lane clearance, including lane width rather than just its center line. */
function clearanceAt(x, y, segments) {
  let clearance = Infinity;
  for (const { ax, ay, dx, dy, lengthSq, half } of segments) {
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / lengthSq, 0, 1);
    clearance = Math.min(clearance, Math.hypot(x - ax - t * dx, y - ay - t * dy) - half);
  }
  return clearance;
}

function instances(group, geometry, material, objects) {
  if (!objects.length) {
    geometry.dispose();
    for (const item of Array.isArray(material) ? new Set(material) : [material]) {
      item.map?.dispose();
      item.dispose();
    }
    return;
  }
  const mesh = new THREE.InstancedMesh(geometry, material, objects.length);
  const transform = new THREE.Object3D();
  objects.forEach(({ x, y, height, w, h, d, color }, index) => {
    transform.position.set(x, height, -y);
    transform.scale.set(w, h, d);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    if (color) mesh.setColorAt(index, new THREE.Color(color));
  });
  group.add(mesh);
}

/** Populate safe setbacks with buildings and verge trees. These objects are visual only. */
export function buildScenery(bounds, lanes, junctions) {
  const group = new THREE.Group();
  const [xmin, ymin, xmax, ymax] = bounds;
  const segments = lanes.flatMap(({ shape, width }) => shape.slice(1).flatMap(([bx, by], index) => {
    const [ax, ay] = shape[index];
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    return lengthSq ? [{ ax, ay, dx, dy, lengthSq, half: width / 2 }] : [];
  }));
  const nearJunction = (x, y, margin) => junctions.some(j => Math.hypot(x - j.x, y - j.y) < margin + (j.tls ? 22 : 14));
  const buildings = [[], [], []];
  const trees = [];
  const footprint = [];
  const wallColors = ['#e8d8bc', '#ceb6a1', '#e5e1d7', '#b9c7c8', '#d1c5b6', '#baa799'];
  for (let x = xmin - 24; x <= xmax + 24; x += 32) {
    for (let y = ymin - 24; y <= ymax + 24; y += 32) {
      const seed = hash(`${x}:${y}`);
      const bx = x + seed % 9 - 4;
      const by = y + (seed >>> 4) % 9 - 4;
      const clearance = clearanceAt(bx, by, segments);
      const variant = seed % 3;
      const w = 10 + (seed >>> 8) % 13;
      const d = 10 + (seed >>> 15) % 13;
      const radius = Math.hypot(w, d) / 2;
      if (seed % 7 !== 0 && clearance > radius + 7 && clearance < 90 && !nearJunction(bx, by, radius)) {
        const h = [7.2, 13.2, 20.4][variant] + (seed >>> 21) % 4;
        const building = { x: bx, y: by, height: h / 2 - 0.25, w, h, d, color: wallColors[(seed >>> 5) % wallColors.length] };
        buildings[variant].push(building);
        footprint.push({ x: bx, y: by, radius });
      }
    }
  }

  // Set trees back from the actual lane edges and keep intersections and building footprints clear.
  for (let x = xmin - 8; x <= xmax + 8; x += 14) {
    for (let y = ymin - 8; y <= ymax + 8; y += 14) {
      const seed = hash(`tree:${x}:${y}`);
      if (seed % 4 === 0) continue;
      const tx = x + seed % 5 - 2;
      const ty = y + (seed >>> 6) % 5 - 2;
      const clearance = clearanceAt(tx, ty, segments);
      if (clearance < 4.5 || clearance > 34 || nearJunction(tx, ty, 2)
        || footprint.some(b => Math.hypot(tx - b.x, ty - b.y) < b.radius + 2.5)) continue;
      trees.push({ x: tx, y: ty, size: 0.8 + (seed >>> 12) % 7 * 0.08, color: ['#62834d', '#537947', '#789350'][seed % 3] });
    }
  }
  buildings.forEach((batch, index) => {
    const sides = new THREE.MeshLambertMaterial({ map: facadeTexture([2, 4, 6][index], index === 0 ? 3 : 4) });
    const roof = new THREE.MeshLambertMaterial({ color: '#918980' });
    instances(group, new THREE.BoxGeometry(1, 1, 1), [sides, sides, roof, roof, sides, sides], batch);
  });
  instances(group, new THREE.CylinderGeometry(0.11, 0.16, 1, 7), new THREE.MeshLambertMaterial({ color: '#6d5945' }),
    trees.map(({ x, y, size }) => ({ x, y, height: size * 1.4 - 0.25, w: size, h: size * 2.8, d: size })));
  instances(group, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial(),
    trees.map(({ x, y, size, color }) => ({ x, y, height: size * 3.35 - 0.25, w: size * 2.05, h: size * 2.35, d: size * 1.85, color })));
  return group;
}
