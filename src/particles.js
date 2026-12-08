import * as THREE from 'three';

function createGroundCrackTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.9)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const rays = [
    [64, 64, 34, 24, 16, 10],
    [64, 64, 96, 30, 114, 18],
    [64, 64, 94, 88, 116, 106],
    [64, 64, 32, 92, 16, 112],
    [64, 64, 64, 26, 58, 10],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of rays) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createInkSplatTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.beginPath();
  ctx.arc(64, 64, 22, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const dist = 24 + (i % 2) * 14;
    ctx.beginPath();
    ctx.arc(64 + Math.cos(ang) * dist, 64 + Math.sin(ang) * dist, 5 + (i % 3) * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBoltGeometry() {
  const points = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.28, 0.14, 0.35),
    new THREE.Vector3(-0.24, -0.05, 0.72),
    new THREE.Vector3(0.22, 0.12, 1.08),
    new THREE.Vector3(0, 0, 1.5),
  ];
  return new THREE.BufferGeometry().setFromPoints(points);
}

/**
 * Pooled, zero-allocation particle & anime VFX manager tuned to Small Magic 50% scale.
 * Pre-allocates reusable particle meshes, lightning bolts, shockwave rings, and ground decals.
 */
export class ImpactParticles {
  constructor(scene) {
    this.scene = scene;
    this.vfxRoot = new THREE.Group();
    this.scene.add(this.vfxRoot);

    this.sparkGeo = new THREE.BoxGeometry(0.038, 0.038, 0.18);
    this.dustGeo = new THREE.SphereGeometry(0.06, 6, 6);
    this.trailGeo = new THREE.SphereGeometry(0.076, 6, 6);
    this.pebbleGeo = new THREE.DodecahedronGeometry(0.064, 0);
    this.ringGeo = new THREE.TorusGeometry(1.0, 0.028, 8, 40);
    this.ringGeo.rotateX(Math.PI / 2);
    this.decalGeo = new THREE.PlaneGeometry(1.65, 1.65);
    this.decalGeo.rotateX(-Math.PI / 2);
    this.boltGeo = createBoltGeometry();

    this.crackTex = createGroundCrackTexture();
    this.inkSplatTex = createInkSplatTexture();

    this._dirVec = new THREE.Vector3();
    this._upVec = new THREE.Vector3(0, 0, 1);
    this._tmpColor = new THREE.Color();

    // 1. Pre-allocated particle pool (zero GC during match)
    this.particlePool = [];
    for (let i = 0; i < 240; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.visible = false;
      this.vfxRoot.add(mesh);
      this.particlePool.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.3,
        isSpark: false,
        baseScale: 1,
        baseOpacity: 0.9,
        gravity: 16,
      });
    }

    // 2. Pre-allocated ground ripple ring pool
    this.ringPool = [];
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.vfxRoot.add(mesh);
      this.ringPool.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.45,
        startRadius: 0.25,
        maxRadius: 6.0,
        baseOpacity: 0.72,
      });
    }

    // 3. Pre-allocated anime zig-zag lightning bolt pool
    this.boltPool = [];
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.LineBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0,
      });
      const line = new THREE.Line(this.boltGeo, mat);
      line.visible = false;
      this.vfxRoot.add(line);
      this.boltPool.push({
        active: false,
        line,
        mat,
        life: 0,
        maxLife: 0.16,
        baseOpacity: 0.9,
      });
    }

    // 4. Pre-allocated ground crack & ink-splat decal pool
    this.decalPool = [];
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.crackTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(this.decalGeo, mat);
      mesh.visible = false;
      this.vfxRoot.add(mesh);
      this.decalPool.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.5,
        baseOpacity: 0.85,
      });
    }

    this._particleCursor = 0;
    this._ringCursor = 0;
    this._boltCursor = 0;
    this._decalCursor = 0;

    this._initHeroProps();
  }

  _initHeroProps() {
    this.heroGroup = new THREE.Group();
    this.heroGroup.visible = false;
    this.scene.add(this.heroGroup);

    // 1. Lightning Hero Sheath + Thick 3D Crackling Arc Shards + Nib Core
    this.lightningHero = new THREE.Group();
    const sheathGeo = new THREE.CylinderGeometry(0.32, 0.54, 4.9, 14, 1, true);
    sheathGeo.rotateX(Math.PI / 2);
    this.lightningSheathMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x38bdf8).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lightningHero.add(new THREE.Mesh(sheathGeo, this.lightningSheathMat));

    const nibOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 10),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xe0f2fe).multiplyScalar(1.8),
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    nibOrb.position.set(0, 0, 2.35);
    this.lightningHero.add(nibOrb);

    const shardGeo = new THREE.BoxGeometry(0.052, 0.052, 1.15);
    this.lightningCageBolts = [];
    for (let i = 0; i < 6; i++) {
      const bMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(i % 2 === 0 ? 0xffffff : 0x38bdf8).multiplyScalar(1.75),
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const shard = new THREE.Mesh(shardGeo, bMat);
      this.lightningHero.add(shard);
      this.lightningCageBolts.push(shard);
    }
    this.heroGroup.add(this.lightningHero);

    // 2. Super Strength Blazing Fire Plume Aura (sheathing along pen's live tilted Z-axis)
    this.strengthHero = new THREE.Group();
    const innerFlameGeo = new THREE.ConeGeometry(0.58, 5.2, 14, 1, true);
    innerFlameGeo.rotateX(Math.PI / 2);
    const outerFlameGeo = new THREE.ConeGeometry(0.92, 6.0, 14, 1, true);
    outerFlameGeo.rotateX(Math.PI / 2);
    this.strengthInnerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfbbf24).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.strengthOuterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff5a1f).multiplyScalar(1.38),
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.strengthInnerCone = new THREE.Mesh(innerFlameGeo, this.strengthInnerMat);
    this.strengthInnerCone.position.z = 0.25;
    this.strengthOuterCone = new THREE.Mesh(outerFlameGeo, this.strengthOuterMat);
    this.strengthOuterCone.position.z = 0.1;
    this.strengthHero.add(this.strengthInnerCone, this.strengthOuterCone);
    this.heroGroup.add(this.strengthHero);

    // 3. Teleport Clone Twin Hologram Ghost Wing Blades
    this.cloneHero = new THREE.Group();
    this.cloneGhosts = [];
    const ghostBarrelGeo = new THREE.CylinderGeometry(0.24, 0.26, 4.6, 12);
    ghostBarrelGeo.rotateX(Math.PI / 2);
    const ghostTipGeo = new THREE.ConeGeometry(0.24, 0.85, 12);
    ghostTipGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 2; i++) {
      const gWrap = new THREE.Group();
      const gMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x38bdf8).multiplyScalar(1.35),
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const gWireMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xbae6fd).multiplyScalar(1.3),
        wireframe: true,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      });
      const bMesh = new THREE.Mesh(ghostBarrelGeo, gMat);
      const wMesh = new THREE.Mesh(ghostBarrelGeo, gWireMat);
      const tMesh = new THREE.Mesh(ghostTipGeo, gMat);
      tMesh.position.z = 2.68;
      gWrap.add(bMesh, wMesh, tMesh);
      this.cloneHero.add(gWrap);
      this.cloneGhosts.push(gWrap);
    }
    this.heroGroup.add(this.cloneHero);

    // 4. Anchor Shield Spectral 3D Anchor + 4 Diagonal Seal Chains + Translucent Dome
    this.shieldHero = new THREE.Group();
    const anchorMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x34d399).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.88,
    });
    this.anchorMesh = new THREE.Group();
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.3, 10), anchorMat);
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.35, 10), anchorMat);
    cross.rotation.z = Math.PI / 2;
    cross.position.y = 0.65;
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 20), anchorMat);
    crownRing.position.y = 1.25;
    const flukeArc = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.1, 8, 24, Math.PI),
      anchorMat,
    );
    flukeArc.rotation.z = Math.PI;
    flukeArc.position.y = -0.35;
    this.anchorMesh.add(shank, cross, crownRing, flukeArc);
    this.shieldHero.add(this.anchorMesh);

    const chainBeamGeo = new THREE.CylinderGeometry(0.055, 0.055, 3.4, 6);
    this.chainBeams = [];
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const beam = new THREE.Mesh(chainBeamGeo, anchorMat);
      beam.position.set(Math.cos(ang) * 1.25, 0.65, Math.sin(ang) * 1.25);
      beam.rotation.order = 'YXZ';
      beam.rotation.y = -ang;
      beam.rotation.z = 0.88;
      this.shieldHero.add(beam);
      this.chainBeams.push(beam);
    }

    const heroDomeGeo = new THREE.SphereGeometry(2.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    this.shieldHeroDomeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x10b981).multiplyScalar(1.2),
      wireframe: true,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shieldHeroDome = new THREE.Mesh(heroDomeGeo, this.shieldHeroDomeMat);
    this.shieldHero.add(this.shieldHeroDome);
    this.heroGroup.add(this.shieldHero);

    // 5. Shockwave Swirling Painted Ink Brush-Stroke Tornado Ribbons
    this.shockwaveHero = new THREE.Group();
    this.inkRibbons = [];
    const inkPalette = [0x0f172a, 0x334155, 0x7e22ce, 0x1e293b, 0xa855f7];
    for (let i = 0; i < 5; i++) {
      const rGeo = new THREE.TorusGeometry(0.95 + i * 0.56, 0.082 + i * 0.014, 8, 32, Math.PI * 1.48);
      rGeo.rotateX(Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(inkPalette[i]).multiplyScalar(i === 2 || i === 4 ? 1.45 : 1.1),
        transparent: true,
        opacity: 0.88,
      });
      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.position.y = 0.24 + i * 0.44;
      rMesh.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.2;
      this.shockwaveHero.add(rMesh);
      this.inkRibbons.push(rMesh);
    }
    this.heroGroup.add(this.shockwaveHero);
  }

  hideHeroProps() {
    if (!this.heroGroup) return;
    this.heroGroup.visible = false;
    this.lightningHero.visible = false;
    this.strengthHero.visible = false;
    this.cloneHero.visible = false;
    this.shieldHero.visible = false;
    this.shockwaveHero.visible = false;
  }

  updateHeroProp(powerId, bodyPos, visualPos, visualQuat, dir, progress, timeSec) {
    if (!this.heroGroup) return;
    this.heroGroup.visible = true;
    this.lightningHero.visible = powerId === 'lightning';
    this.strengthHero.visible = powerId === 'strength';
    this.cloneHero.visible = powerId === 'clone';
    this.shieldHero.visible = powerId === 'shield';
    this.shockwaveHero.visible = powerId === 'shockwave';

    if (powerId === 'lightning') {
      this.lightningHero.position.copy(visualPos);
      this.lightningHero.quaternion.copy(visualQuat);
      const pulse = 0.94 + Math.sin(timeSec * 32) * 0.12;
      this.lightningHero.scale.set(pulse, pulse, 1.0);
      this.lightningSheathMat.opacity = 0.2 + 0.14 * Math.sin(progress * Math.PI);
      for (let i = 0; i < this.lightningCageBolts.length; i++) {
        const b = this.lightningCageBolts[i];
        const ang = timeSec * (i % 2 === 0 ? 7.5 : -6.5) + (i / 6) * Math.PI * 2;
        const rad = 0.56 + Math.sin(timeSec * 24 + i) * 0.14;
        b.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, -0.6 + (i % 3) * 0.95);
        b.rotation.set(
          Math.sin(timeSec * 22 + i * 2.1) * 0.45,
          Math.cos(timeSec * 19 + i) * 0.45,
          ang,
        );
      }
    } else if (powerId === 'strength') {
      this.strengthHero.position.copy(visualPos);
      this.strengthHero.quaternion.copy(visualQuat);
      const flick = 0.94 + Math.sin(timeSec * 28) * 0.14;
      this.strengthInnerCone.scale.set(flick, flick, 0.96 + Math.cos(timeSec * 24) * 0.1);
      this.strengthOuterCone.scale.set(flick * 1.1, flick * 1.1, 1.0 + Math.sin(timeSec * 19) * 0.14);
    } else if (powerId === 'clone') {
      const spread = 1.22 * Math.sin(Math.min(1, progress * 1.25) * Math.PI * 0.5);
      this.cloneHero.position.copy(visualPos);
      this.cloneHero.quaternion.copy(visualQuat);
      this.cloneGhosts[0].position.set(-spread, 0.36, -0.4);
      this.cloneGhosts[0].rotation.set(0.05, 0.16, 0.06);
      this.cloneGhosts[1].position.set(spread, 0.36, -0.4);
      this.cloneGhosts[1].rotation.set(0.05, -0.16, -0.06);
    } else if (powerId === 'shield') {
      const rise = Math.min(1, progress * 1.35);
      this.shieldHero.position.set(bodyPos.x, 0.02, bodyPos.z);
      this.anchorMesh.position.set(0, 1.25 + rise * 1.05, 0);
      this.anchorMesh.rotation.y = timeSec * 2.2;
      this.anchorMesh.scale.setScalar(1.15);
      const domeGrow = 0.45 + rise * 0.6;
      this.shieldHeroDome.scale.setScalar(domeGrow);
      this.shieldHeroDomeMat.opacity = 0.2 + 0.28 * rise;
      for (const b of this.chainBeams) {
        b.scale.set(1, Math.max(0.08, rise), 1);
      }
    } else if (powerId === 'shockwave') {
      this.shockwaveHero.position.set(bodyPos.x, 0.05, bodyPos.z);
      for (let i = 0; i < this.inkRibbons.length; i++) {
        const rib = this.inkRibbons[i];
        rib.rotation.y = (i % 2 === 0 ? 1 : -1) * timeSec * (5.5 + i * 1.4);
        const squeeze = 1.22 - 0.34 * progress;
        rib.scale.set(squeeze, 1, squeeze);
      }
    }
  }

  _allocParticle() {
    for (let i = 0; i < this.particlePool.length; i++) {
      const slot = this.particlePool[i];
      if (!slot.active) return slot;
    }
    const slot = this.particlePool[this._particleCursor];
    this._particleCursor = (this._particleCursor + 1) % this.particlePool.length;
    return slot;
  }

  _spawnParticle({
    geo,
    x,
    y,
    z,
    vx,
    vy,
    vz,
    colorHex,
    hdrMult = 1.45,
    maxLife = 0.25,
    baseScale = 0.85,
    baseOpacity = 0.88,
    isSpark = false,
    gravity = 16,
  }) {
    const slot = this._allocParticle();
    if (slot.mesh.geometry !== geo) {
      slot.mesh.geometry = geo;
    }
    this._tmpColor.setHex(colorHex).multiplyScalar(hdrMult);
    slot.mat.color.copy(this._tmpColor);
    slot.mat.opacity = baseOpacity;
    slot.mesh.position.set(x, Math.max(0.05, y), z);
    slot.mesh.scale.setScalar(baseScale);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.visible = true;

    slot.active = true;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.baseScale = baseScale;
    slot.baseOpacity = baseOpacity;
    slot.isSpark = isSpark;
    slot.gravity = gravity;
  }

  _spawnRing({
    x,
    y = 0.08,
    z,
    colorHex,
    hdrMult = 1.4,
    delay = 0,
    maxLife = 0.38,
    startRadius = 0.25,
    maxRadius = 6.0,
    baseOpacity = 0.68,
  }) {
    let slot = this.ringPool.find((r) => !r.active);
    if (!slot) {
      slot = this.ringPool[this._ringCursor];
      this._ringCursor = (this._ringCursor + 1) % this.ringPool.length;
    }
    this._tmpColor.setHex(colorHex).multiplyScalar(hdrMult);
    slot.mat.color.copy(this._tmpColor);
    slot.mat.opacity = 0;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(startRadius);
    slot.mesh.visible = delay <= 0;

    slot.active = true;
    slot.life = -delay;
    slot.maxLife = maxLife;
    slot.startRadius = startRadius;
    slot.maxRadius = maxRadius;
    slot.baseOpacity = baseOpacity;
  }

  _spawnBolt({ x, y = 0.28, z, yaw, pitch = 0, scale = 1.0, colorHex = 0x7dd3fc, maxLife = 0.14 }) {
    let slot = this.boltPool.find((b) => !b.active);
    if (!slot) {
      slot = this.boltPool[this._boltCursor];
      this._boltCursor = (this._boltCursor + 1) % this.boltPool.length;
    }
    this._tmpColor.setHex(colorHex).multiplyScalar(1.7);
    slot.mat.color.copy(this._tmpColor);
    slot.mat.opacity = 0.92;
    slot.line.position.set(x, Math.max(0.1, y), z);
    slot.line.rotation.set(pitch, yaw, (Math.random() - 0.5) * 1.4);
    slot.line.scale.setScalar(scale);
    slot.line.visible = true;

    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.baseOpacity = 0.92;
  }

  _spawnDecal({ x, z, tex, colorHex = 0xffffff, size = 1.5, maxLife = 0.55, baseOpacity = 0.78 }) {
    let slot = this.decalPool.find((d) => !d.active);
    if (!slot) {
      slot = this.decalPool[this._decalCursor];
      this._decalCursor = (this._decalCursor + 1) % this.decalPool.length;
    }
    slot.mat.map = tex;
    slot.mat.needsUpdate = true;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = baseOpacity;
    slot.mesh.position.set(x, 0.012, z);
    slot.mesh.rotation.y = Math.random() * Math.PI * 2;
    slot.mesh.scale.setScalar(size);
    slot.mesh.visible = true;

    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.baseOpacity = baseOpacity;
  }

  emitPenSparks(position, intensity = 1) {
    const count = Math.min(12, Math.max(4, Math.round(intensity * 7)));
    for (let i = 0; i < count; i++) {
      const hex = i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xffcf6b : 0x7dd3fc;
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.2 + Math.random() * 3.6) * Math.min(1.25, intensity);
      this._spawnParticle({
        geo: this.sparkGeo,
        x: position.x,
        y: Math.max(0.08, position.y),
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 1.5 + Math.random() * 2.8,
        vz: Math.sin(ang) * spd,
        colorHex: hex,
        hdrMult: 1.65,
        maxLife: 0.2 + Math.random() * 0.12,
        baseScale: 0.85,
        isSpark: true,
        gravity: 20,
      });
    }
  }

  emitWoodSparks(position, intensity = 1) {
    const count = Math.min(8, Math.max(3, Math.round(intensity * 5)));
    for (let i = 0; i < count; i++) {
      const isEmber = i % 2 === 0;
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.3 + Math.random() * 2.6) * Math.min(1.25, intensity);
      this._spawnParticle({
        geo: isEmber ? this.sparkGeo : this.dustGeo,
        x: position.x,
        y: Math.max(0.05, position.y),
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: (isEmber ? 1.3 : 0.7) + Math.random() * 1.6,
        vz: Math.sin(ang) * spd,
        colorHex: isEmber ? 0xffbe55 : 0xd9a066,
        hdrMult: isEmber ? 1.45 : 1.0,
        maxLife: 0.2 + Math.random() * 0.12,
        baseScale: 0.78,
        isSpark: isEmber,
        gravity: 19,
      });
    }
  }

  emitGlideTrail(position, primaryHex) {
    const cHex = typeof primaryHex === 'string' ? parseInt(primaryHex.replace('#', ''), 16) : primaryHex;
    this._spawnParticle({
      geo: this.trailGeo,
      x: position.x + (Math.random() - 0.5) * 0.16,
      y: position.y + 0.04,
      z: position.z + (Math.random() - 0.5) * 0.16,
      vx: (Math.random() - 0.5) * 0.3,
      vy: 0.15 + Math.random() * 0.25,
      vz: (Math.random() - 0.5) * 0.3,
      colorHex: Number.isFinite(cHex) ? cHex : 0x38bdf8,
      hdrMult: 1.2,
      maxLife: 0.24,
      baseScale: 0.55,
      baseOpacity: 0.45,
      gravity: 0.4,
    });
  }

  // === ATTACK 1: LIGHTNING SPEED [Q] - 50% SCALE ===
  emitLightningWindupSparks(position) {
    this._spawnBolt({
      x: position.x,
      y: Math.max(0.18, position.y + 0.06),
      z: position.z,
      yaw: Math.random() * Math.PI * 2,
      pitch: (Math.random() - 0.5) * 0.6,
      scale: 0.85,
      colorHex: 0x7dd3fc,
      maxLife: 0.14,
    });
    for (let i = 0; i < 3; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.2;
      this._spawnParticle({
        geo: this.sparkGeo,
        x: position.x + (Math.random() - 0.5) * 0.25,
        y: Math.max(0.14, position.y),
        z: position.z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(ang) * spd,
        vy: 0.9 + Math.random() * 1.4,
        vz: Math.sin(ang) * spd,
        colorHex: i === 0 ? 0xe0f2fe : 0x38bdf8,
        hdrMult: 1.6,
        maxLife: 0.16,
        baseScale: 0.68,
        isSpark: true,
        gravity: 8,
      });
    }
  }

  emitCyanTrail(position, count = 1) {
    if (Math.random() < 0.45) {
      this._spawnBolt({
        x: position.x,
        y: Math.max(0.2, position.y + 0.05),
        z: position.z,
        yaw: Math.random() * Math.PI * 2,
        scale: 0.95,
        colorHex: 0x38bdf8,
        maxLife: 0.13,
      });
    }
    for (let i = 0; i < count; i++) {
      this._spawnParticle({
        geo: i % 2 === 0 ? this.trailGeo : this.sparkGeo,
        x: position.x + (Math.random() - 0.5) * 0.18,
        y: Math.max(0.08, position.y + (Math.random() - 0.5) * 0.08),
        z: position.z + (Math.random() - 0.5) * 0.18,
        vx: (Math.random() - 0.5) * 0.55,
        vy: 0.22 + Math.random() * 0.4,
        vz: (Math.random() - 0.5) * 0.55,
        colorHex: i % 2 === 0 ? 0x38bdf8 : 0xe0f2fe,
        hdrMult: 1.55,
        maxLife: 0.26,
        baseScale: 0.62,
        baseOpacity: 0.6,
        isSpark: i % 2 === 1,
        gravity: 2,
      });
    }
  }

  emitLightningImpact(position) {
    this._spawnRing({
      x: position.x,
      y: 0.09,
      z: position.z,
      colorHex: 0x7dd3fc,
      hdrMult: 1.45,
      maxLife: 0.26,
      maxRadius: 3.1,
      baseOpacity: 0.62,
    });
    for (let i = 0; i < 4; i++) {
      this._spawnBolt({
        x: position.x,
        y: 0.2,
        z: position.z,
        yaw: (i / 4) * Math.PI * 2 + Math.random() * 0.35,
        pitch: -0.25,
        scale: 1.15,
        colorHex: i % 2 === 0 ? 0xffffff : 0x38bdf8,
        maxLife: 0.2,
      });
    }
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 2.6 + Math.random() * 2.8;
      this._spawnParticle({
        geo: this.sparkGeo,
        x: position.x,
        y: 0.16,
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 1.8,
        vz: Math.sin(ang) * spd,
        colorHex: i % 2 === 0 ? 0xffffff : 0x38bdf8,
        hdrMult: 1.75,
        maxLife: 0.22,
        baseScale: 0.85,
        isSpark: true,
        gravity: 16,
      });
    }
    this._spawnDecal({
      x: position.x,
      z: position.z,
      tex: this.crackTex,
      colorHex: 0xbae6fd,
      size: 1.25,
      maxLife: 0.65,
      baseOpacity: 0.72,
    });
  }

  // === ATTACK 2: SUPER STRENGTH [E] - 50% SCALE ===
  emitStrengthWindupAura(position) {
    if (Math.random() < 0.45) {
      this._spawnRing({
        x: position.x,
        y: 0.14,
        z: position.z,
        colorHex: 0xf97316,
        hdrMult: 1.35,
        maxLife: 0.28,
        startRadius: 1.8,
        maxRadius: -1.3,
        baseOpacity: 0.45,
      });
    }
    for (let i = 0; i < 3; i++) {
      this._spawnParticle({
        geo: this.dustGeo,
        x: position.x + (Math.random() - 0.5) * 0.55,
        y: Math.max(0.2, position.y + 0.4 + Math.random() * 0.55),
        z: position.z + (Math.random() - 0.5) * 0.55,
        vx: (Math.random() - 0.5) * 0.65,
        vy: 1.1 + Math.random() * 0.9,
        vz: (Math.random() - 0.5) * 0.65,
        colorHex: i === 0 ? 0xff5a1f : 0xfbbf24,
        hdrMult: 1.45,
        maxLife: 0.26,
        baseScale: 0.72,
        baseOpacity: 0.65,
        gravity: 1,
      });
    }
  }

  emitFieryEmbers(position, count = 1) {
    for (let i = 0; i < count; i++) {
      this._spawnParticle({
        geo: this.dustGeo,
        x: position.x + (Math.random() - 0.5) * 0.34,
        y: Math.max(0.08, position.y + Math.random() * 0.14),
        z: position.z + (Math.random() - 0.5) * 0.34,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 0.8 + Math.random() * 1.1,
        vz: (Math.random() - 0.5) * 0.8,
        colorHex: i % 2 === 0 ? 0xf97316 : 0xfbbf24,
        hdrMult: 1.45,
        maxLife: 0.26,
        baseScale: 0.64,
        baseOpacity: 0.58,
        gravity: 3.5,
      });
    }
  }

  emitStrengthImpact(position) {
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      this._spawnRing({
        x: position.x,
        y: 0.08 + ringIdx * 0.04,
        z: position.z,
        colorHex: ringIdx === 0 ? 0xef4444 : 0xfb923c,
        hdrMult: 1.35,
        delay: ringIdx * 0.08,
        maxLife: 0.38,
        maxRadius: ringIdx === 0 ? 4.4 : 2.9,
        baseOpacity: 0.62,
      });
    }
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.6 + Math.random() * 2.1;
      this._spawnParticle({
        geo: this.pebbleGeo,
        x: position.x + Math.cos(ang) * 0.22,
        y: 0.14,
        z: position.z + Math.sin(ang) * 0.22,
        vx: Math.cos(ang) * spd,
        vy: 2.3 + Math.random() * 1.7,
        vz: Math.sin(ang) * spd,
        colorHex: 0x78553a,
        hdrMult: 1.0,
        maxLife: 0.42,
        baseScale: 0.9,
        baseOpacity: 0.9,
        gravity: 21,
      });
    }
    for (let i = 0; i < 6; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.1 + Math.random() * 1.6;
      this._spawnParticle({
        geo: this.dustGeo,
        x: position.x,
        y: 0.1,
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 0.85 + Math.random() * 0.8,
        vz: Math.sin(ang) * spd,
        colorHex: 0xc2b29b,
        hdrMult: 1.0,
        maxLife: 0.36,
        baseScale: 1.2,
        baseOpacity: 0.52,
        gravity: 2.4,
      });
    }
  }

  // === ATTACK 3: TELEPORTATION CLONE [R] - 50% SCALE ===
  emitCloneWindupTrail(position) {
    this._spawnRing({
      x: position.x,
      y: 0.22 + Math.random() * 0.35,
      z: position.z,
      colorHex: 0x38bdf8,
      hdrMult: 1.35,
      maxLife: 0.22,
      startRadius: 1.2,
      maxRadius: -0.6,
      baseOpacity: 0.48,
    });
    for (let i = 0; i < 3; i++) {
      this._spawnParticle({
        geo: this.trailGeo,
        x: position.x + (Math.random() - 0.5) * 0.48,
        y: Math.max(0.12, position.y + 0.08),
        z: position.z + (Math.random() - 0.5) * 0.48,
        vx: (Math.random() - 0.5) * 0.45,
        vy: 0.4 + Math.random() * 0.45,
        vz: (Math.random() - 0.5) * 0.45,
        colorHex: 0x38bdf8,
        hdrMult: 1.35,
        maxLife: 0.24,
        baseScale: 0.65,
        baseOpacity: 0.48,
        gravity: 0.5,
      });
    }
  }

  emitTeleportPortal(position, hexColor = 0x38bdf8) {
    this._spawnRing({
      x: position.x,
      y: 0.09,
      z: position.z,
      colorHex: hexColor,
      hdrMult: 1.35,
      maxLife: 0.35,
      maxRadius: 2.9,
      baseOpacity: 0.62,
    });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const spd = 1.8 + Math.random() * 1.4;
      this._spawnParticle({
        geo: this.sparkGeo,
        x: position.x,
        y: 0.16,
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 1.2 + Math.random() * 1.2,
        vz: Math.sin(ang) * spd,
        colorHex: i % 2 === 0 ? 0x38bdf8 : 0xbae6fd,
        hdrMult: 1.45,
        maxLife: 0.24,
        baseScale: 0.65,
        baseOpacity: 0.72,
        isSpark: true,
        gravity: 9,
      });
    }
  }

  emitCloneTrail(position, count = 1) {
    for (let i = 0; i < count; i++) {
      this._spawnParticle({
        geo: this.trailGeo,
        x: position.x + (Math.random() - 0.5) * 0.18,
        y: Math.max(0.08, position.y + 0.04),
        z: position.z + (Math.random() - 0.5) * 0.18,
        vx: (Math.random() - 0.5) * 0.35,
        vy: 0.25 + Math.random() * 0.4,
        vz: (Math.random() - 0.5) * 0.35,
        colorHex: 0x38bdf8,
        hdrMult: 1.35,
        maxLife: 0.24,
        baseScale: 0.52,
        baseOpacity: 0.45,
        gravity: 1,
      });
    }
  }

  emitCloneInkSplatter(position) {
    this._spawnDecal({
      x: position.x,
      z: position.z,
      tex: this.inkSplatTex,
      colorHex: 0x38bdf8,
      size: 1.35,
      maxLife: 0.55,
      baseOpacity: 0.72,
    });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 1.8 + Math.random() * 1.8;
      this._spawnParticle({
        geo: this.dustGeo,
        x: position.x,
        y: 0.14,
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 1.2 + Math.random() * 1.1,
        vz: Math.sin(ang) * spd,
        colorHex: i % 2 === 0 ? 0x0284c7 : 0x0f172a,
        hdrMult: 1.15,
        maxLife: 0.26,
        baseScale: 0.72,
        baseOpacity: 0.78,
        gravity: 15,
      });
    }
  }

  // === ATTACK 4: ANCHOR SHIELD [F] - 50% SCALE ===
  emitShieldWindupSwirl(position) {
    this._spawnRing({
      x: position.x,
      y: 0.08,
      z: position.z,
      colorHex: 0x34d399,
      hdrMult: 1.25,
      maxLife: 0.26,
      maxRadius: 2.3,
      baseOpacity: 0.52,
    });
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.4;
      this._spawnParticle({
        geo: this.trailGeo,
        x: position.x + Math.cos(ang) * 0.65,
        y: 0.22,
        z: position.z + Math.sin(ang) * 0.65,
        vx: -Math.sin(ang) * 1.8,
        vy: 0.65,
        vz: Math.cos(ang) * 1.8,
        colorHex: 0x34d399,
        hdrMult: 1.3,
        maxLife: 0.24,
        baseScale: 0.54,
        baseOpacity: 0.55,
        gravity: 0,
      });
    }
  }

  emitShieldDeflect(position) {
    this._spawnRing({
      x: position.x,
      y: Math.max(0.1, position.y * 0.5),
      z: position.z,
      colorHex: 0x34d399,
      hdrMult: 1.35,
      maxLife: 0.34,
      maxRadius: 2.6,
      baseOpacity: 0.64,
    });
    for (let i = 0; i < 6; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 2.2;
      this._spawnParticle({
        geo: this.sparkGeo,
        x: position.x,
        y: Math.max(0.1, position.y),
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 1.2 + Math.random() * 1.4,
        vz: Math.sin(ang) * spd,
        colorHex: i % 2 === 0 ? 0x34d399 : 0xa7f3d0,
        hdrMult: 1.45,
        maxLife: 0.24,
        baseScale: 0.65,
        baseOpacity: 0.72,
        isSpark: true,
        gravity: 12,
      });
    }
  }

  // === ATTACK 5: SHOCKWAVE [Space] - 50% SCALE ===
  emitShockwaveWindupInk(position) {
    if (Math.random() < 0.5) {
      this._spawnRing({
        x: position.x,
        y: 0.1,
        z: position.z,
        colorHex: 0x475569,
        hdrMult: 1.05,
        maxLife: 0.28,
        startRadius: 2.6,
        maxRadius: -2.1,
        baseOpacity: 0.5,
      });
    }
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.4;
      this._spawnParticle({
        geo: this.dustGeo,
        x: position.x + Math.cos(ang) * 1.05,
        y: 0.18 + Math.random() * 0.28,
        z: position.z + Math.sin(ang) * 1.05,
        vx: -Math.cos(ang) * 1.65,
        vy: 0.55,
        vz: -Math.sin(ang) * 1.65,
        colorHex: i % 2 === 0 ? 0x334155 : 0x6b21a8,
        hdrMult: 1.15,
        maxLife: 0.28,
        baseScale: 0.82,
        baseOpacity: 0.65,
        gravity: 0.5,
      });
    }
  }

  emitShockwavePulse(position) {
    // 1-2 small faint fast-fading circular ripples (50% cut radius) + tiny quiet dust puff
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      this._spawnRing({
        x: position.x,
        y: 0.08 + ringIdx * 0.04,
        z: position.z,
        colorHex: ringIdx === 0 ? 0x94a3b8 : 0xa855f7,
        hdrMult: 1.25,
        delay: ringIdx * 0.09,
        maxLife: 0.48,
        maxRadius: ringIdx === 0 ? 9.6 : 6.6,
        baseOpacity: 0.62,
      });
    }
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 3.0 + Math.random() * 1.8;
      this._spawnParticle({
        geo: this.dustGeo,
        x: position.x,
        y: 0.12,
        z: position.z,
        vx: Math.cos(ang) * spd,
        vy: 0.85 + Math.random() * 0.9,
        vz: Math.sin(ang) * spd,
        colorHex: i % 2 === 0 ? 0x94a3b8 : 0xc084fc,
        hdrMult: 1.15,
        maxLife: 0.34,
        baseScale: 0.86,
        baseOpacity: 0.56,
        gravity: 3.5,
      });
    }
  }

  update(dt) {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;

      if (p.mesh.position.y < 0.03 && p.vy < 0) {
        p.mesh.position.y = 0.03;
        p.vy = -p.vy * 0.4;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }

      if (p.isSpark) {
        this._dirVec.set(p.vx, p.vy, p.vz);
        if (this._dirVec.lengthSq() > 0.01) {
          this._dirVec.normalize();
          p.mesh.quaternion.setFromUnitVectors(this._upVec, this._dirVec);
        }
      }

      const t = p.life / p.maxLife;
      p.mat.opacity = p.baseOpacity * (1 - t);
      const scale = p.baseScale * (p.isSpark ? Math.max(0.25, 1 - t * 0.65) : 1 - t * 0.45);
      p.mesh.scale.setScalar(scale);
    }

    for (let i = 0; i < this.ringPool.length; i++) {
      const r = this.ringPool[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life < 0) {
        r.mesh.visible = false;
        continue;
      }
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      r.mesh.visible = true;
      const t = r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = Math.max(0.08, r.startRadius + ease * r.maxRadius);
      r.mesh.scale.set(radius, 1, radius);
      r.mat.opacity = r.baseOpacity * (1 - t);
    }

    for (let i = 0; i < this.boltPool.length; i++) {
      const b = this.boltPool[i];
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.maxLife) {
        b.active = false;
        b.line.visible = false;
        continue;
      }
      const t = b.life / b.maxLife;
      b.mat.opacity = b.baseOpacity * (1 - t);
    }

    for (let i = 0; i < this.decalPool.length; i++) {
      const d = this.decalPool[i];
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      const t = d.life / d.maxLife;
      d.mat.opacity = d.baseOpacity * (1 - t * t);
    }
  }
}
