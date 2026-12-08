import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { PEN_HALF_LENGTH } from './pen.js';

const MAX_PULL_DIST = 7.5;
const MIN_PULL_DIST = 0.45;
const MAX_LAUNCH_SPEED = 20.8;
const MIN_LAUNCH_SPEED = 3.6;
const DOT_COUNT = 18;

export class SlingshotAimer {
  constructor(scene, camera, domElement) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;

    this.raycaster = new THREE.Raycaster();
    this.aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.18);
    this.pointerNDC = new THREE.Vector2();

    this.isAiming = false;
    this.activePointerId = null;
    this.controllablePens = [];
    this.activePen = null;
    this.strikeOffsetZ = 0; // local Z along pen (-1.55 to +1.55)
    this.anchorWorld = new THREE.Vector3();
    this.currentDragWorld = new THREE.Vector3();
    this.launchDir = new THREE.Vector3(1, 0, 0);
    this.powerRatio = 0;
    this.spinHint = 0; // -1..+1 torque preview
    this.armedPowerId = null;

    this.onLaunch = null; // callback({ pen, dir, powerRatio, strikeWorld, spinHint })
    this.onPowerUpdate = null; // callback({ isAiming, powerRatio, spinHint, armedPowerId })
    this.onSelectPen = null; // callback(pen)

    this._buildVisuals();
    this._bindEvents();
  }

  _buildVisuals() {
    this.group = new THREE.Group();
    this.group.visible = false;

    // 1. Dotted trajectory spheres
    this.dots = [];
    const dotGeo = new THREE.SphereGeometry(0.15, 12, 10);
    for (let i = 0; i < DOT_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x2be3a8,
        transparent: true,
        opacity: 0.92,
      });
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.scale.set(1.0, 0.55, 1.0);
      this.group.add(dot);
      this.dots.push(dot);
    }

    // 2. 3D Arrowhead at the end of the dotted trajectory
    const headGeo = new THREE.ConeGeometry(0.42, 0.96, 14);
    headGeo.rotateX(Math.PI / 2); // point along +Z
    this.headMat = new THREE.MeshBasicMaterial({
      color: 0x2be3a8,
      transparent: true,
      opacity: 0.96,
    });
    this.arrowHead = new THREE.Mesh(headGeo, this.headMat);
    this.group.add(this.arrowHead);

    // 3. Strike-point ring around the grabbed spot on the pen
    const strikeGeo = new THREE.TorusGeometry(0.48, 0.055, 10, 28);
    this.strikeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });
    this.strikeRing = new THREE.Mesh(strikeGeo, this.strikeMat);
    this.group.add(this.strikeRing);

    // 4. Pull-back slingshot tether line (from strike point back to cursor)
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.tetherMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
    });
    this.tetherLine = new THREE.Line(lineGeo, this.tetherMat);
    this.group.add(this.tetherLine);

    // 5. Pull handle puck at dragged point
    const puckGeo = new THREE.RingGeometry(0.14, 0.24, 24);
    puckGeo.rotateX(-Math.PI / 2);
    this.puckMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    this.pullPuck = new THREE.Mesh(puckGeo, this.puckMat);
    this.group.add(this.pullPuck);

    // 6. Curved spin-preview arc (visible when aiming off-center)
    const spinGeo = new THREE.RingGeometry(0.46, 0.54, 24, 1, 0, Math.PI * 1.15);
    spinGeo.rotateX(-Math.PI / 2);
    this.spinMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    this.spinArc = new THREE.Mesh(spinGeo, this.spinMat);
    this.group.add(this.spinArc);

    this.scene.add(this.group);
  }

  _bindEvents() {
    this._onPointerDown = (e) => this._handlePointerDown(e);
    this._onPointerMove = (e) => this._handlePointerMove(e);
    this._onPointerUp = (e) => this._handlePointerUp(e);
    this._onPointerCancel = () => this.cancel();

    this.domElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerCancel);
  }

  dispose() {
    this.domElement.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerCancel);
  }

  setEnabled(penOrList, primaryPen = null) {
    if (!penOrList) {
      this.controllablePens = [];
      this.activePen = null;
      this.cancel();
      return;
    }
    this.controllablePens = Array.isArray(penOrList) ? penOrList.filter(Boolean) : [penOrList];
    const nextActive =
      primaryPen && this.controllablePens.includes(primaryPen)
        ? primaryPen
        : (this.controllablePens[0] ?? null);
    this.activePen = nextActive;
    if (!this.activePen) {
      this.cancel();
    }
  }

  setArmedPower(powerId) {
    this.armedPowerId = powerId;
    if (this.isAiming) {
      this.onPowerUpdate?.({
        isAiming: true,
        powerRatio: this.powerRatio,
        spinHint: this.spinHint,
        armedPowerId: this.armedPowerId,
      });
    }
  }

  _updateRayFromEvent(e) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
  }

  _intersectAimPlane(target) {
    return this.raycaster.ray.intersectPlane(this.aimPlane, target);
  }

  _handlePointerDown(e) {
    if (!this.activePen || this.controllablePens.length === 0 || e.button !== 0) return;

    this._updateRayFromEvent(e);
    const planeHit = new THREE.Vector3();
    if (!this._intersectAimPlane(planeHit)) return;

    // 1. Check direct hit on any controllable team pen's hit capsule
    const hitMeshes = this.controllablePens.map((p) => p.hitMesh);
    const hits = this.raycaster.intersectObjects(hitMeshes, false);
    if (hits.length > 0) {
      const hitPenId = hits[0].object.userData.penId;
      const matched = this.controllablePens.find((p) => p.id === hitPenId);
      if (matched && matched !== this.activePen) {
        this.activePen = matched;
        this.onSelectPen?.(matched);
      }
      const localPt = this.activePen.root.worldToLocal(hits[0].point.clone());
      this.strikeOffsetZ = THREE.MathUtils.clamp(localPt.z, -(PEN_HALF_LENGTH - 0.38), PEN_HALF_LENGTH - 0.38);
    } else {
      // 2. Otherwise snap to nearest controllable pen within reach, or fallback to highlighted activePen
      let nearest = null;
      let nearestDist = Infinity;
      for (const p of this.controllablePens) {
        const d = planeHit.distanceTo(p.root.position);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = p;
        }
      }
      if (nearest && nearestDist <= 5.6) {
        if (nearest !== this.activePen) {
          this.activePen = nearest;
          this.onSelectPen?.(nearest);
        }
        const localPlanePt = this.activePen.root.worldToLocal(planeHit.clone());
        this.strikeOffsetZ = THREE.MathUtils.clamp(localPlanePt.z, -(PEN_HALF_LENGTH - 0.38), PEN_HALF_LENGTH - 0.38);
      } else {
        this.strikeOffsetZ = 0;
      }
    }

    // Compute world anchor at selected strike offset
    this.anchorWorld.set(0, 0, this.strikeOffsetZ);
    this.activePen.root.localToWorld(this.anchorWorld);
    this.anchorWorld.y = 0.22;

    this.currentDragWorld.copy(this.anchorWorld);
    this.isAiming = true;
    this.activePointerId = e.pointerId;
    this.powerRatio = 0;
    this.spinHint = 0;

    try {
      this.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }

    this.group.visible = true;
    this._updateAimGeometry(performance.now() * 0.001);
  }

  _handlePointerMove(e) {
    if (!this.isAiming || e.pointerId !== this.activePointerId) return;
    this._updateRayFromEvent(e);
    const hit = new THREE.Vector3();
    if (this._intersectAimPlane(hit)) {
      this.currentDragWorld.copy(hit);
      this._computePowerAndDirection();
    }
  }

  _handlePointerUp(e) {
    if (!this.isAiming || e.pointerId !== this.activePointerId) return;

    try {
      if (this.domElement.hasPointerCapture(e.pointerId)) {
        this.domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    this._computePowerAndDirection();

    const shouldLaunch = this.powerRatio > 0 && this.activePen;
    const launchPower = this.powerRatio;
    const launchDirCopy = this.launchDir.clone();
    const strikeWorld = this.anchorWorld.clone();
    const spinVal = this.spinHint;
    const pen = this.activePen;

    this.isAiming = false;
    this.activePointerId = null;
    this.group.visible = false;
    this.onPowerUpdate?.({
      isAiming: false,
      powerRatio: 0,
      spinHint: 0,
      armedPowerId: this.armedPowerId,
    });

    if (shouldLaunch) {
      this.onLaunch?.({
        pen,
        dir: launchDirCopy,
        powerRatio: launchPower,
        strikeWorld,
        spinHint: spinVal,
      });
    }
  }

  cancel() {
    this.isAiming = false;
    this.activePointerId = null;
    this.powerRatio = 0;
    this.spinHint = 0;
    this.group.visible = false;
    this.onPowerUpdate?.({
      isAiming: false,
      powerRatio: 0,
      spinHint: 0,
      armedPowerId: this.armedPowerId,
    });
  }

  _computePowerAndDirection() {
    const pull = new THREE.Vector3().subVectors(this.anchorWorld, this.currentDragWorld);
    pull.y = 0;
    const dist = pull.length();

    if (dist < MIN_PULL_DIST) {
      this.powerRatio = 0;
      this.spinHint = 0;
      this.onPowerUpdate?.({
        isAiming: true,
        powerRatio: 0,
        spinHint: 0,
        armedPowerId: this.armedPowerId,
      });
      return;
    }

    const clamped = Math.min(dist, MAX_PULL_DIST);
    this.powerRatio = (clamped - MIN_PULL_DIST) / (MAX_PULL_DIST - MIN_PULL_DIST);
    this.launchDir.copy(pull).normalize();

    // Compute predicted yaw torque sign: r x F (Y component = rx*Fz - rz*Fx)
    if (this.activePen) {
      const rx = this.anchorWorld.x - this.activePen.body.position.x;
      const rz = this.anchorWorld.z - this.activePen.body.position.z;
      const crossY = rx * this.launchDir.z - rz * this.launchDir.x;
      this.spinHint = THREE.MathUtils.clamp(crossY / 1.4, -1, 1);
    }

    this.onPowerUpdate?.({
      isAiming: true,
      powerRatio: this.powerRatio,
      spinHint: this.spinHint,
      armedPowerId: this.armedPowerId,
    });
  }

  applySlingshotImpulse(
    pen,
    dir,
    powerRatio,
    strikeWorld,
    forceMultiplier = 1.0,
    spinMultiplier = 1.0,
  ) {
    // Apply pen type speed & spin personality + upgrades smoothly
    const penSpeedMult = pen.penType?.speedMult ?? 1.0;
    const penSpinMult = pen.penType?.spinMult ?? 1.0;
    const speed =
      (MIN_LAUNCH_SPEED + (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED) * powerRatio) *
      forceMultiplier *
      penSpeedMult;
    const mag = speed * pen.body.mass;
    const impulse = new CANNON.Vec3(dir.x * mag, 0, dir.z * mag);
    const totalSpin = spinMultiplier * penSpinMult * 1.15;
    const relX = (strikeWorld.x - pen.body.position.x) * totalSpin;
    const relZ = (strikeWorld.z - pen.body.position.z) * totalSpin;
    pen.body.applyImpulse(impulse, new CANNON.Vec3(relX, 0, relZ));

    // Noticeable natural rotational spin even on near-center shots without fan-blade spinning
    const crossZ = relX * dir.z - relZ * dir.x;
    if (Math.abs(crossZ) < 0.28) {
      const nibBias = (pen.slotIndex + Math.round(pen.body.position.x)) % 2 === 0 ? 1 : -1;
      pen.body.angularVelocity.y += nibBias * (1.4 + powerRatio * 1.6) * penSpinMult;
    }
    // Realistic tabletop yaw angular cap (~1.2 rev/s peak on full tip strikes)
    pen.body.angularVelocity.y = THREE.MathUtils.clamp(pen.body.angularVelocity.y, -7.5, 7.5);
  }

  /**
   * Used both during live player drag and optionally to preview CPU aim!
   */
  showPreviewTrajectory(pen, strikeOffsetZ, dir, powerRatio, timeSec) {
    this.anchorWorld.set(0, 0, strikeOffsetZ);
    pen.root.localToWorld(this.anchorWorld);
    this.anchorWorld.y = 0.22;
    this.launchDir.copy(dir).normalize();
    this.powerRatio = powerRatio;

    const rx = this.anchorWorld.x - pen.body.position.x;
    const rz = this.anchorWorld.z - pen.body.position.z;
    this.spinHint = THREE.MathUtils.clamp((rx * dir.z - rz * dir.x) / 1.4, -1, 1);

    const pullLen = MIN_PULL_DIST + powerRatio * (MAX_PULL_DIST - MIN_PULL_DIST);
    this.currentDragWorld.copy(this.anchorWorld).addScaledVector(this.launchDir, -pullLen);

    this.group.visible = true;
    this._updateAimGeometry(timeSec);
  }

  hidePreview() {
    if (!this.isAiming) {
      this.group.visible = false;
    }
  }

  update(timeSec) {
    if (!this.isAiming || !this.activePen) return;
    // Keep anchor synced to pen
    this.anchorWorld.set(0, 0, this.strikeOffsetZ);
    this.activePen.root.localToWorld(this.anchorWorld);
    this.anchorWorld.y = 0.22;
    this._computePowerAndDirection();
    this._updateAimGeometry(timeSec);
  }

  _updateAimGeometry(timeSec) {
    // Strike ring aligned around the pen's local axis
    if (this.activePen) {
      this.strikeRing.position.copy(this.anchorWorld);
      this.strikeRing.quaternion.copy(this.activePen.root.quaternion);
    }

    // Color ramp: power-tinted or armed-power themed (HDR boosted for UnrealBloomPass glow)
    const color = new THREE.Color();
    if (this.armedPowerId === 'lightning') {
      color.setHex(0x22d3ee);
    } else if (this.armedPowerId === 'strength') {
      color.setHex(0xff5a1f);
    } else if (this.armedPowerId === 'shockwave') {
      color.setHex(0xc084fc);
    } else if (this.armedPowerId === 'shield') {
      color.setHex(0x34d399);
    } else if (this.armedPowerId === 'clone') {
      color.setHex(0xf472b6);
    } else if (this.powerRatio < 0.45) {
      color.lerpColors(new THREE.Color(0x2be3a8), new THREE.Color(0xffb703), this.powerRatio / 0.45);
    } else {
      color.lerpColors(
        new THREE.Color(0xffb703),
        new THREE.Color(0xff4229),
        (this.powerRatio - 0.45) / 0.55,
      );
    }
    const bloomColor = color.clone().multiplyScalar(1.38);

    const active = this.powerRatio > 0.01;
    this.arrowHead.visible = active;
    this.tetherLine.visible = active;
    this.pullPuck.visible = true;

    // Pull puck at clamped drag position
    const pullVec = new THREE.Vector3().subVectors(this.currentDragWorld, this.anchorWorld);
    pullVec.y = 0;
    if (pullVec.length() > MAX_PULL_DIST) {
      pullVec.setLength(MAX_PULL_DIST);
    }
    const clampedDrag = new THREE.Vector3().addVectors(this.anchorWorld, pullVec);
    clampedDrag.y = 0.06;
    this.pullPuck.position.copy(clampedDrag);
    this.puckMat.color.copy(active ? color : new THREE.Color(0x94a3b8));

    // Update tether line
    const posAttr = this.tetherLine.geometry.attributes.position;
    posAttr.setXYZ(0, this.anchorWorld.x, 0.2, this.anchorWorld.z);
    posAttr.setXYZ(1, clampedDrag.x, 0.08, clampedDrag.z);
    posAttr.needsUpdate = true;
    this.tetherMat.color.copy(color);

    // Dotted trajectory arrow tuned for enlarged 56x80 desk
    const totalLen = 2.4 + this.powerRatio * 18.0;
    const phase = (timeSec * 2.4) % 1;

    for (let i = 0; i < DOT_COUNT; i++) {
      const dot = this.dots[i];
      dot.visible = active;
      if (!active) continue;

      const t = (i + phase) / DOT_COUNT;
      const distAlong = 0.48 + t * (totalLen - 0.72);
      dot.position.set(
        this.anchorWorld.x + this.launchDir.x * distAlong,
        0.24 + Math.sin(t * Math.PI) * 0.08,
        this.anchorWorld.z + this.launchDir.z * distAlong,
      );

      // Smooth fade near tip & base
      const scale = 0.65 + (1 - t) * 0.45;
      dot.scale.set(scale, scale * 0.55, scale);
      dot.material.color.copy(bloomColor);
      dot.material.opacity = 0.95 * (1 - t * 0.25);
    }

    if (active) {
      this.arrowHead.position.set(
        this.anchorWorld.x + this.launchDir.x * totalLen,
        0.24,
        this.anchorWorld.z + this.launchDir.z * totalLen,
      );
      const yaw = Math.atan2(this.launchDir.x, this.launchDir.z);
      this.arrowHead.rotation.set(0, yaw, 0);
      this.headMat.color.copy(bloomColor);
    }

    // Curved spin-preview arc around pen center
    if (active && Math.abs(this.spinHint) > 0.16 && this.activePen) {
      this.spinArc.visible = true;
      this.spinArc.position.set(
        this.activePen.body.position.x,
        0.04,
        this.activePen.body.position.z,
      );
      this.spinArc.rotation.y = timeSec * (this.spinHint > 0 ? 5.5 : -5.5);
      this.spinMat.opacity = Math.min(0.75, Math.abs(this.spinHint) * 0.75);
    } else {
      this.spinArc.visible = false;
    }
  }
}
