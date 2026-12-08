import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { DESK_WIDTH, DESK_DEPTH } from './arena.js';
import { getPenTypeById } from './pensCatalog.js';

export const PEN_SCALE = 1.35;
export const PEN_LENGTH = 3.85 * PEN_SCALE;
export const PEN_HALF_LENGTH = PEN_LENGTH / 2;
export const PEN_RADIUS = 0.205 * PEN_SCALE;
export const PEN_BASE_MASS = 0.42;

export const COLLISION_GROUP_ARENA = 1;
export const COLLISION_GROUP_P1 = 2;
export const COLLISION_GROUP_P2 = 4;
export const COLLISION_GROUP_CLONE_P1 = 8;
export const COLLISION_GROUP_CLONE_P2 = 16;

const _tmpForward = new CANNON.Vec3();
const _tmpRight = new CANNON.Vec3();
const _tmpLocalZ = new CANNON.Vec3(0, 0, 1);

let _cachedToonGrad = null;
function getAnimeToonGradient() {
  if (_cachedToonGrad) return _cachedToonGrad;
  // High-contrast 3-band cel-shaded gradient map
  const data = new Uint8Array([82, 82, 82, 255, 178, 178, 178, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  _cachedToonGrad = tex;
  return tex;
}

let _cachedAnchorChainTex = null;
function getAnchorChainTexture() {
  if (_cachedAnchorChainTex) return _cachedAnchorChainTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Subtle translucent emerald ring + chain links + center anchor glyph
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.52)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 3;
  for (let a = 0; a < 4; a++) {
    const ang = (a / 4) * Math.PI * 2 + Math.PI / 4;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    for (let r = 36; r <= 96; r += 16) {
      ctx.save();
      ctx.translate(128 + cos * r, 128 + sin * r);
      ctx.rotate(ang);
      ctx.strokeRect(-6, -3, 12, 6);
      ctx.restore();
    }
  }

  // Subtle anchor silhouette in center
  ctx.strokeStyle = 'rgba(110, 231, 183, 0.65)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 94);
  ctx.lineTo(128, 162);
  ctx.moveTo(114, 112);
  ctx.lineTo(142, 112);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 134, 24, 0.25 * Math.PI, 0.75 * Math.PI);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cachedAnchorChainTex = tex;
  return tex;
}

function isBodyOnDesk(body) {
  const p = body.position;
  return (
    p.y > -0.28 &&
    p.y < 1.2 &&
    Math.abs(p.x) <= DESK_WIDTH / 2 + 0.25 &&
    Math.abs(p.z) <= DESK_DEPTH / 2 + 0.25
  );
}

function hasBodyFallenOff(body) {
  const p = body.position;
  const outsideX = Math.abs(p.x) > DESK_WIDTH / 2 + 0.15;
  const outsideZ = Math.abs(p.z) > DESK_DEPTH / 2 + 0.15;
  return p.y < -0.55 || ((outsideX || outsideZ) && p.y < -0.1);
}

function applySmoothDeskFriction(body, dt, frictionMult = 1.0) {
  if (body.type === CANNON.Body.STATIC) return;
  if (!isBodyOnDesk(body) || body.position.y > PEN_RADIUS + 0.16) return;

  const v = body.velocity;
  const w = body.angularVelocity;

  body.quaternion.vmult(_tmpLocalZ, _tmpForward);
  _tmpForward.y = 0;
  const fLen = Math.hypot(_tmpForward.x, _tmpForward.z);
  if (fLen > 1e-4) {
    _tmpForward.x /= fLen;
    _tmpForward.z /= fLen;
  } else {
    _tmpForward.set(0, 0, 1);
  }

  const vPar = v.x * _tmpForward.x + v.z * _tmpForward.z;
  const vPerpX = v.x - vPar * _tmpForward.x;
  const vPerpZ = v.z - vPar * _tmpForward.z;
  const vPerpMag = Math.hypot(vPerpX, vPerpZ);

  // Realistic rough wooden school-desk resistance so pens feel weighty and grip the surface
  const parSpeed = Math.abs(vPar);
  if (parSpeed > 0.001) {
    const decel = Math.min(parSpeed, (5.4 + parSpeed * 0.18) * frictionMult * dt);
    const sign = vPar > 0 ? 1 : -1;
    v.x -= _tmpForward.x * sign * decel;
    v.z -= _tmpForward.z * sign * decel;
  }

  // Rougher lateral skid resistance prevents icy sideways drifting
  if (vPerpMag > 0.001) {
    const decel = Math.min(vPerpMag, (6.4 + vPerpMag * 0.20) * frictionMult * dt);
    v.x -= (vPerpX / vPerpMag) * decel;
    v.z -= (vPerpZ / vPerpMag) * decel;
  }

  // Balanced rotational yaw damping so flicks visibly spin smoothly while slowing down with the pen
  const wyMag = Math.abs(w.y);
  if (wyMag > 0.001) {
    const spinDecel = Math.min(wyMag, (4.2 + wyMag * 0.28) * frictionMult * dt);
    w.y -= Math.sign(w.y) * spinDecel;
  }

  // Subtle damped cylindrical barrel roll on sideways desk movement
  _tmpRight.set(_tmpForward.z, 0, -_tmpForward.x);
  const vSide = v.x * _tmpRight.x + v.z * _tmpRight.z;
  const wRoll = w.x * _tmpForward.x + w.z * _tmpForward.z;
  if (vPerpMag > 0.35) {
    const desiredRoll = THREE.MathUtils.clamp((-vSide / PEN_RADIUS) * 0.24, -6.5, 6.5);
    const rollAdjust = (desiredRoll - wRoll) * Math.min(1, 7.5 * dt);
    w.x += _tmpForward.x * rollAdjust;
    w.z += _tmpForward.z * rollAdjust;
  } else {
    const wRollMag = Math.abs(wRoll);
    if (wRollMag > 0.001) {
      const rollDecel = Math.min(wRollMag, (8.0 + wRollMag * 0.5) * dt);
      const sign = wRoll > 0 ? 1 : -1;
      w.x -= _tmpForward.x * sign * rollDecel;
      w.z -= _tmpForward.z * sign * rollDecel;
    }
  }

  if (v.lengthSquared() < 0.045 && w.lengthSquared() < 0.18) {
    v.x = 0;
    v.z = 0;
    w.set(0, 0, 0);
  }
}

function addPenCapsuleShapes(body, radiusScale = 1.0) {
  const r = PEN_RADIUS * radiusScale;
  for (const zOff of [-1.45, -0.95, -0.45, 0.05, 0.55, 1.05]) {
    body.addShape(new CANNON.Sphere(r), new CANNON.Vec3(0, 0, zOff * PEN_SCALE));
  }
  body.addShape(new CANNON.Sphere(r * 0.74), new CANNON.Vec3(0, 0, 1.46 * PEN_SCALE));
}

function createBarrelBandTexture(label, primaryHex, stripeHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 512, 128);

  ctx.fillStyle = stripeHex;
  ctx.fillRect(0, 10, 512, 10);
  ctx.fillRect(0, 108, 512, 10);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 64);
  ctx.fillText(label, 384, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRubberGripBumpTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#d4d4d4';
  for (let y = 0; y < 256; y += 16) {
    ctx.fillRect(0, y, 256, 6);
  }
  ctx.fillStyle = '#525252';
  for (let x = 0; x < 256; x += 16) {
    ctx.fillRect(x, 0, 3, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

function createHelixSpringGeometry(radius, length, turns, tubeRadius) {
  const points = [];
  const steps = turns * 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    const z = (t - 0.5) * length;
    points.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.TubeGeometry(curve, steps, tubeRadius, 8, false);
}

export function createPenEntity({
  id,
  teamId = 't1',
  slotIndex = 0,
  name,
  penTypeId = 'classic_bic',
  primaryColor,
  primaryHex,
  inkColor,
  gripColor,
  stripeHex,
  badgeLabel,
  world,
  scene,
  penPhysicsMaterial,
}) {
  const penType = getPenTypeById(penTypeId);
  const resolvedPrimaryHex = penType.primaryHex || primaryHex || '#2563eb';
  const resolvedInkHex = penType.inkHex || '#0ea5e9';
  const resolvedGripHex = penType.gripHex || '#1e293b';
  const resolvedStripeHex = penType.stripeHex || stripeHex || '#93c5fd';
  const resolvedMetalHex = penType.metalHex || '#edf2f8';

  const teamHighlightHex = teamId === 't1' ? '#38bdf8' : '#fb7185';
  const teamHighlightColor = new THREE.Color(teamHighlightHex).getHex();
  const resolvedPrimaryColor = new THREE.Color(resolvedPrimaryHex).getHex();
  const resolvedInkColor = new THREE.Color(resolvedInkHex).getHex();
  const resolvedGripColor = new THREE.Color(resolvedGripHex).getHex();
  const resolvedMetalColor = new THREE.Color(resolvedMetalHex).getHex();

  const shapeKind = penType.shape || 'acrylic';
  const radialSegs = shapeKind === 'hex' || shapeKind === 'wood' ? 6 : 24;
  const barrelRadiusScale =
    shapeKind === 'chubby' ? 1.14 : shapeKind === 'sleek' || shapeKind === 'tech' ? 0.91 : 1.0;
  const baseR = 0.205 * barrelRadiusScale;
  const barrelOpacity = penType.opacity ?? 0.42;
  const barrelIsTransparent = barrelOpacity < 0.96;

  const effectiveBaseMass = PEN_BASE_MASS * (penType.massMult ?? 1.0);
  const effectiveFrictionMult = penType.frictionMult ?? 1.0;

  const root = new THREE.Group();
  const visualRoot = new THREE.Group();
  visualRoot.scale.setScalar(PEN_SCALE);
  root.add(visualRoot);

  const toonGrad = getAnimeToonGradient();
  const animeOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x0b101b,
    side: THREE.BackSide,
  });

  // High-contrast cel-shaded / translucent anime barrel material
  const transparentBarrelMat = barrelIsTransparent
    ? new THREE.MeshPhysicalMaterial({
        color: resolvedPrimaryColor,
        transparent: true,
        opacity: barrelOpacity,
        roughness: 0.1,
        metalness: 0.04,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        depthWrite: false,
      })
    : new THREE.MeshToonMaterial({
        color: resolvedPrimaryColor,
        gradientMap: toonGrad,
      });

  const solidPlasticMat = new THREE.MeshToonMaterial({
    color: resolvedPrimaryColor,
    gradientMap: toonGrad,
  });

  const inkTubeMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.48,
    roughness: 0.18,
    metalness: 0.02,
    depthWrite: false,
  });

  const liquidInkMat = new THREE.MeshToonMaterial({
    color: resolvedInkColor,
    emissive: resolvedInkColor,
    emissiveIntensity: 0.16,
    gradientMap: toonGrad,
  });

  const followerGelMat = new THREE.MeshToonMaterial({
    color: 0xfde68a,
    gradientMap: toonGrad,
  });

  const bandMat = new THREE.MeshToonMaterial({
    map: createBarrelBandTexture(badgeLabel, resolvedPrimaryHex, resolvedStripeHex),
    gradientMap: toonGrad,
  });

  const gripBump = createRubberGripBumpTexture();
  const gripMat = new THREE.MeshStandardMaterial({
    color: resolvedGripColor,
    roughness: shapeKind === 'tech' ? 0.5 : 0.88,
    metalness: shapeKind === 'tech' ? 0.42 : 0.04,
    bumpMap: gripBump,
    bumpScale: shapeKind === 'tech' ? 0.016 : 0.01,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: resolvedMetalColor,
    roughness: shapeKind === 'wood' ? 0.24 : 0.18,
    metalness: 0.88,
    envMapIntensity: 1.25,
  });

  const teamBandMat = new THREE.MeshToonMaterial({
    color: teamHighlightColor,
    emissive: teamHighlightColor,
    emissiveIntensity: 0.25,
    gradientMap: toonGrad,
  });

  const brassMat = new THREE.MeshToonMaterial({
    color: 0xe0b65c,
    gradientMap: toonGrad,
  });

  const inkTipMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.26,
    metalness: 0.6,
  });

  // === INTERNAL INK CORE & SPRING ===
  const inkGeo = new THREE.CylinderGeometry(0.062, 0.062, 1.95, 16);
  inkGeo.rotateX(Math.PI / 2);
  const inkMesh = new THREE.Mesh(inkGeo, liquidInkMat);
  inkMesh.position.z = -0.125;
  visualRoot.add(inkMesh);

  const gelGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.11, 14);
  gelGeo.rotateX(Math.PI / 2);
  const gelMesh = new THREE.Mesh(gelGeo, followerGelMat);
  gelMesh.position.z = -1.155;
  visualRoot.add(gelMesh);

  const cartridgeGeo = new THREE.CylinderGeometry(0.084, 0.084, 2.42, 16);
  cartridgeGeo.rotateX(Math.PI / 2);
  const cartridgeMesh = new THREE.Mesh(cartridgeGeo, inkTubeMat);
  cartridgeMesh.position.z = -0.15;
  cartridgeMesh.renderOrder = 1;
  visualRoot.add(cartridgeMesh);

  const feedGeo = new THREE.CylinderGeometry(0.026, 0.044, 0.42, 12);
  feedGeo.rotateX(Math.PI / 2);
  const feedMesh = new THREE.Mesh(feedGeo, brassMat);
  feedMesh.position.z = 1.06;
  visualRoot.add(feedMesh);

  const camRodGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.34, 12);
  camRodGeo.rotateX(Math.PI / 2);
  const camRod = new THREE.Mesh(camRodGeo, chromeMat);
  camRod.position.z = -1.52;
  visualRoot.add(camRod);

  const springGeo = createHelixSpringGeometry(0.106, 0.42, 6, 0.012);
  const springMesh = new THREE.Mesh(springGeo, chromeMat);
  springMesh.position.z = 0.22;
  visualRoot.add(springMesh);

  // === STREAMLINED PEN BARREL (DISTINCT SILHOUETTES, ZERO SIDE SNAGS) ===
  const mainBarrelGeo = new THREE.CylinderGeometry(baseR, baseR, 1.88, radialSegs);
  mainBarrelGeo.rotateX(Math.PI / 2);
  const mainBarrel = new THREE.Mesh(mainBarrelGeo, transparentBarrelMat);
  mainBarrel.position.z = -0.60;
  mainBarrel.castShadow = true;
  mainBarrel.receiveShadow = true;
  mainBarrel.renderOrder = 2;
  visualRoot.add(mainBarrel);

  // Flush sleeve badge + team affiliation band
  const sleeveGeo = new THREE.CylinderGeometry(baseR + 0.002, baseR + 0.002, 0.36, radialSegs);
  sleeveGeo.rotateX(Math.PI / 2);
  const sleeve = new THREE.Mesh(sleeveGeo, bandMat);
  sleeve.position.z = -1.16;
  sleeve.castShadow = true;
  visualRoot.add(sleeve);

  const teamBandGeo = new THREE.CylinderGeometry(baseR + 0.004, baseR + 0.004, 0.14, radialSegs);
  teamBandGeo.rotateX(Math.PI / 2);
  const teamBand = new THREE.Mesh(teamBandGeo, teamBandMat);
  teamBand.position.z = -1.43;
  visualRoot.add(teamBand);

  const metallicTrimGeo = new THREE.CylinderGeometry(baseR + 0.003, baseR + 0.003, 0.09, radialSegs);
  metallicTrimGeo.rotateX(Math.PI / 2);
  const midCollar = new THREE.Mesh(metallicTrimGeo, chromeMat);
  midCollar.position.z = 0.33;
  midCollar.castShadow = true;
  visualRoot.add(midCollar);

  if (shapeKind === 'fountain') {
    const extraRing = new THREE.Mesh(metallicTrimGeo, chromeMat);
    extraRing.position.z = -0.82;
    visualRoot.add(extraRing);
  }

  // === FLUSH ERGONOMIC GRIP ===
  const gripGeo = new THREE.CylinderGeometry(baseR, baseR - 0.005, 0.72, radialSegs);
  gripGeo.rotateX(Math.PI / 2);
  const grip = new THREE.Mesh(gripGeo, gripMat);
  grip.position.z = 0.695;
  grip.castShadow = true;
  grip.receiveShadow = true;
  visualRoot.add(grip);

  const ringGeo = new THREE.TorusGeometry(baseR - 0.004, 0.007, 8, 24);
  for (let i = 0; i < 6; i++) {
    const ring = new THREE.Mesh(ringGeo, gripMat);
    ring.position.z = 0.42 + i * 0.11;
    visualRoot.add(ring);
  }

  const gripAccent = new THREE.Mesh(
    new THREE.TorusGeometry(baseR - 0.002, 0.008, 8, 24),
    solidPlasticMat,
  );
  gripAccent.position.z = 0.38;
  visualRoot.add(gripAccent);

  // === FLUSH METALLIC NOSE CONE, NIB & SMOOTH TAIL ===
  const frontCollarGeo = new THREE.CylinderGeometry(baseR - 0.008, baseR, 0.10, radialSegs);
  frontCollarGeo.rotateX(Math.PI / 2);
  const frontCollar = new THREE.Mesh(frontCollarGeo, chromeMat);
  frontCollar.position.z = 1.09;
  frontCollar.castShadow = true;
  visualRoot.add(frontCollar);

  const rearFerruleGeo = new THREE.CylinderGeometry(baseR, baseR - 0.025, 0.16, radialSegs);
  rearFerruleGeo.rotateX(Math.PI / 2);
  const rearFerrule = new THREE.Mesh(rearFerruleGeo, chromeMat);
  rearFerrule.position.z = -1.60;
  rearFerrule.castShadow = true;
  visualRoot.add(rearFerrule);

  const noseTipScale = shapeKind === 'fountain' ? 1.15 : shapeKind === 'tech' ? 0.88 : 1.0;
  const conePoints = [
    new THREE.Vector2(0.048 * noseTipScale, 1.76),
    new THREE.Vector2(0.088 * barrelRadiusScale, 1.56),
    new THREE.Vector2(0.145 * barrelRadiusScale, 1.36),
    new THREE.Vector2(0.192 * barrelRadiusScale, 1.18),
    new THREE.Vector2(baseR * 0.98, 1.14),
  ];
  const noseGeo = new THREE.LatheGeometry(conePoints, 24);
  noseGeo.rotateX(Math.PI / 2);
  const noseCone = new THREE.Mesh(noseGeo, chromeMat);
  noseCone.castShadow = true;
  noseCone.receiveShadow = true;
  visualRoot.add(noseCone);

  const nibLen = shapeKind === 'fountain' ? 0.24 : shapeKind === 'tech' ? 0.18 : 0.16;
  const nibGeo = new THREE.CylinderGeometry(
    shapeKind === 'tech' ? 0.016 : 0.019,
    shapeKind === 'fountain' ? 0.068 : 0.05,
    nibLen,
    16,
  );
  nibGeo.rotateX(Math.PI / 2);
  const nib = new THREE.Mesh(nibGeo, shapeKind === 'fountain' ? brassMat : chromeMat);
  nib.position.z = 1.76 + nibLen * 0.5;
  nib.castShadow = true;
  visualRoot.add(nib);

  // Subtle fountain-pen ink slit & breather hole accent on nib top
  const slitGeo = new THREE.BoxGeometry(0.01, 0.018, nibLen * 0.68);
  const slitMesh = new THREE.Mesh(slitGeo, inkTipMat);
  slitMesh.position.set(0, 0.028, 1.76 + nibLen * 0.54);
  visualRoot.add(slitMesh);

  // Crisp cel-shaded black ink outline silhouette on barrel & tail
  const barrelOutline = new THREE.Mesh(mainBarrelGeo, animeOutlineMat);
  barrelOutline.position.z = -0.6;
  barrelOutline.scale.set(1.055, 1.055, 1.005);
  visualRoot.add(barrelOutline);

  const noseOutline = new THREE.Mesh(noseGeo, animeOutlineMat);
  noseOutline.scale.set(1.06, 1.06, 1.01);
  visualRoot.add(noseOutline);

  const tipBall = new THREE.Mesh(
    new THREE.SphereGeometry(shapeKind === 'tech' ? 0.018 : 0.025, 12, 12),
    inkTipMat,
  );
  tipBall.position.z = 1.76 + nibLen + 0.01;
  visualRoot.add(tipBall);

  // Smooth rounded rear end button (no cap overhang)
  const tailGeo = new THREE.CylinderGeometry(0.135 * barrelRadiusScale, 0.17 * barrelRadiusScale, 0.20, radialSegs);
  tailGeo.rotateX(Math.PI / 2);
  const tailMesh = new THREE.Mesh(tailGeo, solidPlasticMat);
  tailMesh.position.z = -1.76;
  tailMesh.castShadow = true;
  visualRoot.add(tailMesh);

  const tailTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.135 * barrelRadiusScale, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
    chromeMat,
  );
  tailTip.rotation.x = -Math.PI / 2;
  tailTip.position.z = -1.86;
  visualRoot.add(tailTip);

  // Invisible raycast capsule for responsive click-and-drag across doubled 56x80 table
  const hitGeo = new THREE.CylinderGeometry(0.68 * PEN_SCALE, 0.68 * PEN_SCALE, PEN_LENGTH + 0.7, 12);
  hitGeo.rotateX(Math.PI / 2);
  const hitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  hitMesh.userData.penId = id;
  root.add(hitMesh);

  scene.add(root);

  // Team-colored active turn indicator ring projected flat on desk
  const haloGeo = new THREE.RingGeometry(0.55 * PEN_SCALE, 0.72 * PEN_SCALE, 36);
  haloGeo.rotateX(-Math.PI / 2);
  const haloColor = new THREE.Color(teamHighlightColor).multiplyScalar(1.35);
  const haloMat = new THREE.MeshBasicMaterial({
    color: haloColor,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.y = 0.015;
  scene.add(haloMesh);

  // Power visual overlays
  const powerGlowGeo = new THREE.CylinderGeometry(
    PEN_RADIUS * barrelRadiusScale + 0.065,
    PEN_RADIUS * barrelRadiusScale + 0.065,
    2.75 * PEN_SCALE,
    16,
  );
  powerGlowGeo.rotateX(Math.PI / 2);
  const powerGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const powerGlowMesh = new THREE.Mesh(powerGlowGeo, powerGlowMat);
  powerGlowMesh.position.z = -0.1 * PEN_SCALE;
  root.add(powerGlowMesh);

  // Anchor Shield 50%-sized faint translucent dome & subtle anchor-chain floor ring
  const shieldGroup = new THREE.Group();
  shieldGroup.visible = false;

  const shieldDomeGeo = new THREE.IcosahedronGeometry(PEN_HALF_LENGTH * 0.62 + 0.24, 1);
  shieldDomeGeo.scale(0.42, 0.34, 0.92);
  const shieldFillMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x10b981).multiplyScalar(1.05),
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldWireMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x34d399).multiplyScalar(1.25),
    wireframe: true,
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  shieldGroup.add(new THREE.Mesh(shieldDomeGeo, shieldFillMat));
  shieldGroup.add(new THREE.Mesh(shieldDomeGeo, shieldWireMat));
  root.add(shieldGroup);

  const anchorRingGeo = new THREE.PlaneGeometry(1.38 * PEN_SCALE, 1.38 * PEN_SCALE);
  anchorRingGeo.rotateX(-Math.PI / 2);
  const anchorRingMat = new THREE.MeshBasicMaterial({
    map: getAnchorChainTexture(),
    color: new THREE.Color(0x6ee7b7).multiplyScalar(1.25),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const anchorRingMesh = new THREE.Mesh(anchorRingGeo, anchorRingMat);
  anchorRingMesh.position.y = 0.024;
  scene.add(anchorRingMesh);

  // === CLEAN LIGHTWEIGHT SPHERE-CAPSULE RIGID BODY (ZERO SIDE PINS / POLYGON LOCK) ===
  const isBlueTeam = teamId === 't1';
  const body = new CANNON.Body({
    mass: effectiveBaseMass,
    material: penPhysicsMaterial,
    linearDamping: 0.1,
    angularDamping: 0.14,
    allowSleep: false,
    collisionFilterGroup: isBlueTeam ? COLLISION_GROUP_P1 : COLLISION_GROUP_P2,
    collisionFilterMask: isBlueTeam
      ? COLLISION_GROUP_ARENA | COLLISION_GROUP_P1 | COLLISION_GROUP_P2 | COLLISION_GROUP_CLONE_P2
      : COLLISION_GROUP_ARENA | COLLISION_GROUP_P1 | COLLISION_GROUP_P2 | COLLISION_GROUP_CLONE_P1,
  });

  // Smooth overlapping sphere chain along pen axis for natural helicopter spin & snag-free glide
  addPenCapsuleShapes(body, barrelRadiusScale);

  world.addBody(body);

  const specialPose = { y: 0, forward: 0, yaw: 0, pitch: 0 };

  return {
    id,
    teamId,
    slotIndex,
    name,
    penTypeId: penType.id,
    penType,
    primaryColor: resolvedPrimaryColor,
    primaryHex: resolvedPrimaryHex,
    teamColorHex: teamHighlightHex,
    root,
    hitMesh,
    haloMesh,
    haloMat,
    body,
    eliminated: false,

    getVisualPose(outPos, outQuat) {
      root.updateMatrixWorld(true);
      visualRoot.getWorldPosition(outPos);
      visualRoot.getWorldQuaternion(outQuat);
    },

    setSpecialPose(dy = 0, dForward = 0, dYaw = 0, dPitch = 0) {
      specialPose.y = dy;
      specialPose.forward = dForward;
      specialPose.yaw = dYaw;
      specialPose.pitch = dPitch;
    },

    reset(x, z, yawRad) {
      this.eliminated = false;
      this.setSpecialPose(0, 0, 0, 0);
      body.type = CANNON.Body.DYNAMIC;
      body.mass = effectiveBaseMass;
      body.updateMassProperties();
      body.position.set(x, PEN_RADIUS + 0.02, z);
      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);
      body.force.set(0, 0, 0);
      body.torque.set(0, 0, 0);
      body.quaternion.setFromEuler(0, yawRad, 0);
      shieldGroup.visible = false;
      anchorRingMat.opacity = 0;
      powerGlowMat.opacity = 0;
      this.syncVisual(0, false, null, false);
    },

    setMassMultiplier(mult) {
      if (body.type === CANNON.Body.STATIC) return;
      body.mass = effectiveBaseMass * mult;
      body.updateMassProperties();
      body.wakeUp();
    },

    setAnchored(isAnchored) {
      if (isAnchored) {
        body.type = CANNON.Body.STATIC;
        body.mass = 0;
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.force.set(0, 0, 0);
        body.torque.set(0, 0, 0);
        body.updateMassProperties();
      } else {
        body.type = CANNON.Body.DYNAMIC;
        body.mass = effectiveBaseMass;
        body.updateMassProperties();
        body.wakeUp();
      }
    },

    isOnDesk() {
      return isBodyOnDesk(body);
    },

    getDeskSlideSpeed() {
      if (!this.isOnDesk() || body.position.y > PEN_RADIUS + 0.16) return 0;
      const v = body.velocity;
      const w = body.angularVelocity;
      return Math.hypot(v.x, v.z) + Math.abs(w.y) * 0.35;
    },

    hasFallenOff() {
      return hasBodyFallenOff(body);
    },

    isSettled() {
      if (body.type === CANNON.Body.STATIC) return true;
      const speedSq = body.velocity.lengthSquared();
      const angSq = body.angularVelocity.lengthSquared();
      return speedSq < 0.055 && angSq < 0.22;
    },

    /**
     * Smooth, lightweight laminated-wood sliding friction tailored by pen type grip multiplier.
     */
    applyDeskFriction(dt) {
      applySmoothDeskFriction(body, dt, effectiveFrictionMult);
    },

    syncVisual(timeSec, isActiveTurn, activePowerId = null, isShielded = false) {
      root.position.set(body.position.x, body.position.y, body.position.z);
      root.quaternion.set(
        body.quaternion.x,
        body.quaternion.y,
        body.quaternion.z,
        body.quaternion.w,
      );
      visualRoot.position.set(0, specialPose.y, specialPose.forward);
      visualRoot.rotation.order = 'YXZ';
      visualRoot.rotation.set(specialPose.pitch, specialPose.yaw, 0);

      if (isActiveTurn && this.isOnDesk()) {
        haloMesh.position.set(body.position.x, 0.015, body.position.z);
        const pulse = 1.0 + Math.sin(timeSec * 4.5) * 0.1;
        haloMesh.scale.set(pulse, 1, pulse);
        haloMat.opacity = 0.52 + Math.sin(timeSec * 4.5) * 0.18;
      } else {
        haloMat.opacity = 0.0;
      }

      if (activePowerId === 'strength') {
        powerGlowMat.color.setHex(0xff5a1f).multiplyScalar(1.35);
        powerGlowMat.opacity = 0.2 + Math.sin(timeSec * 10) * 0.07;
      } else if (activePowerId === 'lightning') {
        powerGlowMat.color.setHex(0x38bdf8).multiplyScalar(1.4);
        powerGlowMat.opacity = 0.2 + Math.sin(timeSec * 14) * 0.07;
      } else if (activePowerId === 'shockwave') {
        powerGlowMat.color.setHex(0x94a3b8).multiplyScalar(1.25);
        powerGlowMat.opacity = 0.16 + Math.sin(timeSec * 7) * 0.06;
      } else if (activePowerId === 'clone') {
        powerGlowMat.color.setHex(0x38bdf8).multiplyScalar(1.3);
        powerGlowMat.opacity = 0.18 + Math.sin(timeSec * 12) * 0.06;
      } else {
        powerGlowMat.opacity = 0;
      }

      shieldGroup.visible = isShielded && this.isOnDesk() && !this.eliminated;
      if (shieldGroup.visible) {
        shieldWireMat.opacity = 0.24 + Math.sin(timeSec * 5) * 0.08;
        anchorRingMesh.position.set(body.position.x, 0.024, body.position.z);
        anchorRingMesh.rotation.y = timeSec * 0.5;
        anchorRingMat.opacity = 0.45 + Math.sin(timeSec * 5) * 0.1;
      } else {
        anchorRingMat.opacity = 0;
      }
    },

    dispose() {
      world.removeBody(body);
      scene.remove(root);
      scene.remove(haloMesh);
      scene.remove(anchorRingMesh);
    },
  };
}

/**
 * Spawns a temporary holographic Teleport Clone pen with sphere-capsule collision physics
 * that attacks alongside the real pen and dissolves at turn end.
 */
export function createClonePenEntity({
  ownerId,
  index = 0,
  primaryColor,
  world,
  scene,
  penPhysicsMaterial,
  x,
  z,
  yawRad,
  massScale = 0.72,
}) {
  const root = new THREE.Group();
  const cloneVisual = new THREE.Group();
  cloneVisual.scale.setScalar(PEN_SCALE);
  root.add(cloneVisual);

  const holoBarrelMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.34,
    roughness: 0.12,
    metalness: 0.08,
    depthWrite: false,
  });

  const holoWireMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x7dd3fc).multiplyScalar(1.25),
    wireframe: true,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });

  const holoCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x38bdf8).multiplyScalar(1.3),
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });

  const barrelGeo = new THREE.CylinderGeometry(0.205, 0.205, 2.7, 16, 1);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, holoBarrelMat);
  barrel.position.z = -0.2;
  cloneVisual.add(barrel);

  const wireMesh = new THREE.Mesh(barrelGeo, holoWireMat);
  wireMesh.position.z = -0.2;
  cloneVisual.add(wireMesh);

  const coreGeo = new THREE.CylinderGeometry(0.068, 0.068, 2.8, 12);
  coreGeo.rotateX(Math.PI / 2);
  const coreMesh = new THREE.Mesh(coreGeo, holoCoreMat);
  coreMesh.position.z = -0.1;
  cloneVisual.add(coreMesh);

  const noseGeo = new THREE.ConeGeometry(0.205, 0.74, 14);
  noseGeo.rotateX(Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, holoCoreMat);
  nose.position.z = 1.52;
  cloneVisual.add(nose);

  const tailGeo = new THREE.CylinderGeometry(0.13, 0.18, 0.34, 14);
  tailGeo.rotateX(Math.PI / 2);
  const tail = new THREE.Mesh(tailGeo, holoBarrelMat);
  tail.position.z = -1.72;
  cloneVisual.add(tail);

  scene.add(root);

  const isP1 = ownerId === 'p1' || ownerId === 't1';
  const body = new CANNON.Body({
    mass: PEN_BASE_MASS * massScale,
    material: penPhysicsMaterial,
    linearDamping: 0.1,
    angularDamping: 0.14,
    allowSleep: false,
    collisionFilterGroup: isP1 ? COLLISION_GROUP_CLONE_P1 : COLLISION_GROUP_CLONE_P2,
    collisionFilterMask: isP1
      ? COLLISION_GROUP_ARENA | COLLISION_GROUP_P2 | COLLISION_GROUP_CLONE_P2
      : COLLISION_GROUP_ARENA | COLLISION_GROUP_P1 | COLLISION_GROUP_CLONE_P1,
  });

  addPenCapsuleShapes(body);
  body.position.set(x, PEN_RADIUS + 0.02, z);
  body.quaternion.setFromEuler(0, yawRad, 0);
  world.addBody(body);

  return {
    id: `${ownerId}_clone_${index}`,
    ownerId,
    isClone: true,
    root,
    body,
    applyDeskFriction(dt) {
      applySmoothDeskFriction(body, dt);
    },
    isOnDesk() {
      return isBodyOnDesk(body);
    },
    hasFallenOff() {
      return hasBodyFallenOff(body);
    },
    isSettled() {
      const speedSq = body.velocity.lengthSquared();
      const angSq = body.angularVelocity.lengthSquared();
      return speedSq < 0.08 && angSq < 0.25;
    },
    syncVisual(timeSec, fade = 1.0) {
      root.position.set(body.position.x, body.position.y, body.position.z);
      root.quaternion.set(
        body.quaternion.x,
        body.quaternion.y,
        body.quaternion.z,
        body.quaternion.w,
      );
      const pulse = 0.85 + Math.sin(timeSec * 14 + index * 1.9) * 0.15;
      holoBarrelMat.opacity = 0.42 * fade * pulse;
      holoWireMat.opacity = 0.48 * fade * pulse;
      holoCoreMat.opacity = 0.72 * fade * pulse;
    },
    dispose() {
      world.removeBody(body);
      scene.remove(root);
      barrelGeo.dispose();
      coreGeo.dispose();
      noseGeo.dispose();
      tailGeo.dispose();
      holoBarrelMat.dispose();
      holoWireMat.dispose();
      holoCoreMat.dispose();
    },
  };
}
