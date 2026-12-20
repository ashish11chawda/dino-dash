// Entry for the vendored three.js bundle (npm run vendor → public/vendor/three-bundle.js).
// Only what the renderer uses, so the offline app shell stays small.
export * from 'three';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
