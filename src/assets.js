import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const BASE_WOOD_PATH = './assets/materials/woodTableWorn/';
const HDRI_PATH = './assets/hdri/indoorEnvironmentHdri001/';

function configureTileTexture(texture, repeatX, repeatY, isSRGB = false) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  if (isSRGB) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function loadEnvironmentAndDeskTextures(renderer) {
  const textureLoader = new THREE.TextureLoader();
  const rgbeLoader = new RGBELoader();

  const loadTex = (url) =>
    new Promise((resolve, reject) => {
      textureLoader.load(url, resolve, undefined, reject);
    });

  const loadHdr = (url) =>
    new Promise((resolve, reject) => {
      rgbeLoader.load(url, resolve, undefined, reject);
    });

  const [baseColor, normalMap, roughnessMap, aoMap, envHdr, bgTex] = await Promise.all([
    loadTex(`${BASE_WOOD_PATH}wood_table_worn_baseColor.jpg`),
    loadTex(`${BASE_WOOD_PATH}wood_table_worn_normal.jpg`),
    loadTex(`${BASE_WOOD_PATH}wood_table_worn_roughness.jpg`),
    loadTex(`${BASE_WOOD_PATH}wood_table_worn_ao.jpg`),
    loadHdr(`${HDRI_PATH}indoorenvironmenthdri001_1k.hdr`),
    loadTex(`${HDRI_PATH}indoorenvironmenthdri001_background.jpg`),
  ]);

  // Doubled 56x80 desk (scaled 5.6m x 8.0m texture tiling relative to 0.55m real wood tile)
  const repeatX = 5.60 / 0.55;
  const repeatY = 8.00 / 0.55;

  configureTileTexture(baseColor, repeatX, repeatY, true);
  configureTileTexture(normalMap, repeatX, repeatY, false);
  configureTileTexture(roughnessMap, repeatX, repeatY, false);
  configureTileTexture(aoMap, repeatX, repeatY, false);

  // Yield before heavy PMREM GPU shader compile + cubemap convolution
  await yieldToBrowser();

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  await yieldToBrowser();
  const envRT = pmrem.fromEquirectangular(envHdr);
  envHdr.dispose();
  pmrem.dispose();
  await yieldToBrowser();

  bgTex.mapping = THREE.EquirectangularReflectionMapping;
  bgTex.colorSpace = THREE.SRGBColorSpace;

  return {
    deskMaps: {
      map: baseColor,
      normalMap,
      roughnessMap,
      aoMap,
    },
    envMap: envRT.texture,
    bgTex,
  };
}
