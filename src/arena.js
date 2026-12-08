import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// Enlarged vertical school desk arena (twice previous 28x40 desk) for 1v1, 2v2, and 3v3 team battles
export const DESK_WIDTH = 56.0;
export const DESK_DEPTH = 80.0;
export const DESK_THICKNESS = 0.90;
export const FLOOR_Y = -14.0;

/**
 * Procedural decal overlay for vertical school-desk markings:
 * safe-zone border, center clash circle, and Blue/Red team starting zone brackets.
 */
function createDeskMarkingsTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1460;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle dashed edge warning border
  const pad = 48;
  ctx.strokeStyle = 'rgba(255, 246, 226, 0.16)';
  ctx.lineWidth = 4;
  ctx.setLineDash([22, 16]);
  ctx.strokeRect(pad, pad, canvas.width - pad * 2, canvas.height - pad * 2);

  // Horizontal centerline dividing bottom (Blue Team) and top (Red Team) halves
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 244, 220, 0.15)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(pad + 18, canvas.height / 2);
  ctx.lineTo(canvas.width - pad - 18, canvas.height / 2);
  ctx.stroke();

  // Center clash ring
  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2, 140, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2, 12, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 244, 220, 0.18)';
  ctx.fill();

  // Subtle doodle & ring stain like a real school desk
  ctx.strokeStyle = 'rgba(65, 42, 22, 0.2)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(canvas.width * 0.76, canvas.height * 0.24, 46, 0, Math.PI * 2);
  ctx.stroke();

  // Bottom Blue Team & Top Red Team territory curves
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.24)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(canvas.width * 0.5, canvas.height * 0.72, 135, Math.PI + 0.45, Math.PI * 2 - 0.45);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(239, 68, 68, 0.24)';
  ctx.beginPath();
  ctx.arc(canvas.width * 0.5, canvas.height * 0.28, 135, 0.45, Math.PI - 0.45);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createClassroomFloorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 0, 512, 512);

  const tiles = 4;
  const step = 512 / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = (x + y) % 2 === 0 ? '#cbc5b9' : '#c0b9ac';
      ctx.fillStyle = shade;
      ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(90,82,72,0.08)' : 'rgba(255,255,255,0.08)';
        ctx.fillRect(
          x * step + Math.random() * step,
          y * step + Math.random() * step,
          2,
          2,
        );
      }
    }
  }

  ctx.strokeStyle = 'rgba(72, 68, 60, 0.28)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= tiles; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(512, i * step);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(32, 32);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChalkboardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#203b2c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle chalk smudge clouds
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.beginPath();
    ctx.arc(
      Math.random() * canvas.width,
      Math.random() * canvas.height,
      40 + Math.random() * 80,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(245, 245, 238, 0.78)';
  ctx.font = '700 44px system-ui, sans-serif';
  ctx.fillText('PEN FIGHT ARENA', 64, 90);

  ctx.strokeStyle = 'rgba(245, 245, 238, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(64, 112);
  ctx.lineTo(460, 112);
  ctx.stroke();

  ctx.font = '600 26px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(245, 245, 238, 0.55)';
  ctx.fillText('1. Drag back from pen to slingshot', 64, 168);
  ctx.fillText('2. Hit tip or tail for spin whip', 64, 212);
  ctx.fillText('3. Knock opponent off the desk!', 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildDeskUnit(woodMat, edgeWoodMat, steelMat, trimBandMat, width, depth, includeShelf = true) {
  const unit = new THREE.Group();

  const slabGeo = new THREE.BoxGeometry(width, DESK_THICKNESS, depth);
  slabGeo.setAttribute('uv2', slabGeo.attributes.uv);
  const deskMesh = new THREE.Mesh(slabGeo, [
    edgeWoodMat,
    edgeWoodMat,
    woodMat,
    edgeWoodMat,
    edgeWoodMat,
    edgeWoodMat,
  ]);
  deskMesh.position.set(0, -DESK_THICKNESS / 2, 0);
  deskMesh.receiveShadow = true;
  deskMesh.castShadow = true;
  unit.add(deskMesh);

  const railThickness = 0.22;
  const railHeight = 0.32;
  const insetX = width / 2 - 0.55;
  const insetZ = depth / 2 - 0.55;

  const frontBackRailGeo = new THREE.BoxGeometry(width - 1.0, railHeight, railThickness);
  const sideRailGeo = new THREE.BoxGeometry(railThickness, railHeight, depth - 1.0);

  for (const zSign of [-1, 1]) {
    const rail = new THREE.Mesh(frontBackRailGeo, steelMat);
    rail.position.set(0, -DESK_THICKNESS - railHeight / 2, zSign * insetZ);
    rail.castShadow = true;
    unit.add(rail);
  }
  for (const xSign of [-1, 1]) {
    const rail = new THREE.Mesh(sideRailGeo, steelMat);
    rail.position.set(xSign * insetX, -DESK_THICKNESS - railHeight / 2, 0);
    rail.castShadow = true;
    unit.add(rail);
  }

  if (includeShelf) {
    const shelfGeo = new THREE.BoxGeometry(width - 1.4, 0.14, depth - 1.6);
    const shelf = new THREE.Mesh(shelfGeo, trimBandMat);
    shelf.position.set(0, -1.55, 0);
    shelf.receiveShadow = true;
    shelf.castShadow = true;
    unit.add(shelf);
  }

  const legLength = Math.abs(FLOOR_Y) - DESK_THICKNESS;
  const legGeo = new THREE.CylinderGeometry(0.18, 0.15, legLength, 12);
  const footGeo = new THREE.CylinderGeometry(0.23, 0.25, 0.16, 12);
  const footMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.85 });

  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      const lx = xSign * insetX;
      const lz = zSign * insetZ;
      const leg = new THREE.Mesh(legGeo, steelMat);
      leg.position.set(lx, -DESK_THICKNESS - legLength / 2, lz);
      leg.castShadow = true;
      unit.add(leg);

      const foot = new THREE.Mesh(footGeo, footMat);
      foot.position.set(lx, FLOOR_Y + 0.08, lz);
      unit.add(foot);
    }
  }

  return unit;
}

export function buildSchoolDeskArena(scene, world, deskMaps, deskMaterialPhysics, floorMaterialPhysics) {
  const group = new THREE.Group();

  // Warm honey-oak finish matching authentic school desks
  const woodMat = new THREE.MeshStandardMaterial({
    map: deskMaps.map,
    normalMap: deskMaps.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: deskMaps.roughnessMap,
    roughness: 0.46,
    metalness: 0.04,
    aoMap: deskMaps.aoMap,
    aoMapIntensity: 0.36,
    color: new THREE.Color('#ffe8c8'),
  });

  const edgeWoodMat = new THREE.MeshStandardMaterial({
    map: deskMaps.map,
    normalMap: deskMaps.normalMap,
    roughness: 0.65,
    color: new THREE.Color('#dfb484'),
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.42,
    metalness: 0.78,
  });

  const trimBandMat = new THREE.MeshStandardMaterial({
    color: 0x4b3b2c,
    roughness: 0.6,
    metalness: 0.1,
  });

  // Main playable vertical school desk
  group.add(
    buildDeskUnit(woodMat, edgeWoodMat, steelMat, trimBandMat, DESK_WIDTH, DESK_DEPTH, true),
  );

  // Subtle school-desk markings overlay on top surface
  const markingsMat = new THREE.MeshBasicMaterial({
    map: createDeskMarkingsTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const markingsPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(DESK_WIDTH, DESK_DEPTH),
    markingsMat,
  );
  markingsPlane.rotation.x = -Math.PI / 2;
  markingsPlane.position.y = 0.004;
  group.add(markingsPlane);

  // Surrounding neighbor classroom desks placed outside the enlarged 56x80 desk
  const leftNeighbor = buildDeskUnit(woodMat, edgeWoodMat, steelMat, trimBandMat, 26.0, 42.0, false);
  leftNeighbor.position.set(-50.0, 0, -6.0);
  group.add(leftNeighbor);

  const rightNeighbor = buildDeskUnit(woodMat, edgeWoodMat, steelMat, trimBandMat, 26.0, 42.0, false);
  rightNeighbor.position.set(50.0, 0, -6.0);
  group.add(rightNeighbor);

  // Classroom front wall + framed chalkboard behind the top of the desk
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x717d63,
    roughness: 0.9,
  });
  const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(320, 96), wallMat);
  frontWall.position.set(0, 26.0, -68.0);
  frontWall.receiveShadow = true;
  group.add(frontWall);

  const boardFrame = new THREE.Mesh(
    new THREE.BoxGeometry(68.0, 23.0, 0.8),
    new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.65 }),
  );
  boardFrame.position.set(0, 17.5, -67.35);
  group.add(boardFrame);

  const chalkboard = new THREE.Mesh(
    new THREE.PlaneGeometry(64.5, 20.0),
    new THREE.MeshStandardMaterial({ map: createChalkboardTexture(), roughness: 0.85 }),
  );
  chalkboard.position.set(0, 17.5, -66.9);
  group.add(chalkboard);

  // Classroom tiled floor below the desks
  const floorGeo = new THREE.PlaneGeometry(320, 320);
  const floorMat = new THREE.MeshStandardMaterial({
    map: createClassroomFloorTexture(),
    roughness: 0.68,
    metalness: 0.05,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = FLOOR_Y;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  scene.add(group);

  // Cannon-es Physics Bodies
  const deskBody = new CANNON.Body({
    mass: 0,
    material: deskMaterialPhysics,
    shape: new CANNON.Box(new CANNON.Vec3(DESK_WIDTH / 2, DESK_THICKNESS / 2, DESK_DEPTH / 2)),
    position: new CANNON.Vec3(0, -DESK_THICKNESS / 2, 0),
  });
  world.addBody(deskBody);

  const floorBody = new CANNON.Body({
    mass: 0,
    material: floorMaterialPhysics,
    shape: new CANNON.Plane(),
    position: new CANNON.Vec3(0, FLOOR_Y, 0),
  });
  floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(floorBody);

  return { group, deskBody, floorBody };
}

export function setupClassroomLighting(scene, quality = 'high') {
  const hemi = new THREE.HemisphereLight(0xf6f9ff, 0x8f7357, 1.15);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff5e6, 3.1);
  keyLight.position.set(-44, 70, 48);
  keyLight.castShadow = quality !== 'low';
  const shadowSize = quality === 'high' ? 1536 : 1024;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.near = 8;
  keyLight.shadow.camera.far = 190;
  keyLight.shadow.camera.left = -48;
  keyLight.shadow.camera.right = 48;
  keyLight.shadow.camera.top = 50;
  keyLight.shadow.camera.bottom = -50;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xd6e8ff, 1.1);
  rimLight.position.set(11, 10, -9);
  scene.add(rimLight);

  return { hemi, keyLight, rimLight };
}
