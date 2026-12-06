// Shaders for the world: one shared lighting/sky/fog model used by terrain,
// water, the sky dome and entities, so everything is lit and fogged the
// same way.
//
// Lighting model (per fragment, HDR linear):
//   direct   = sun (or moon) color * N.L * shadow map * (only where sky light is high;
//              Round 12: none at all where the sky can't be seen, see skyGate)
//   ambient  = hemisphere sky color * f(voxel sky light)   -> dark caves, bright meadows
//   torch    = warm light color * f(voxel block light)     -> torches and glowing blocks
//   all scaled by per-vertex ambient occlusion
// The sky is an analytic gradient (zenith/horizon colors, a sunset glow
// band toward the sun, Mie-like halo) driven by uniforms from sky.js. Fog
// fades distant geometry into *that* sky color in the view direction, so
// terrain melts into the horizon, warmer toward a setting sun.
import * as THREE from "three";
import { TILE_PAGE } from "./content/base.js";

// Shared uniform objects. Materials reference these same objects, so
// updating a value here updates every material at once.
export const worldUniforms = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uLightDir: { value: new THREE.Vector3(0, 1, 0) },
  uLightColor: { value: new THREE.Color(1, 1, 1) },
  uSkyZenith: { value: new THREE.Color(0.2, 0.4, 1) },
  uSkyHorizon: { value: new THREE.Color(0.7, 0.8, 1) },
  uSkyGlow: { value: new THREE.Color(0, 0, 0) },
  uSunGlowColor: { value: new THREE.Color(1, 0.9, 0.7) },
  uAmbientSky: { value: new THREE.Color(0.5, 0.6, 0.8) },
  uAmbientGround: { value: new THREE.Color(0.3, 0.28, 0.25) },
  uTorchColor: { value: new THREE.Color(1.05, 0.62, 0.28) },
  uTime: { value: 0 },
  uNight: { value: 0 },
  uNightVision: { value: 0 }, // (Round 11: the potion: 0-1, main.js)
  // (Round 12) The eye's own voxel sky light (0-1, eased; main.js): the air
  // around a viewer in a cave glows with no sky haze or mist (applyFogLit).
  uEyeSky: { value: 1 },
  uFog: { value: new THREE.Vector4(80, 150, 0.004, 0.0) }, // start, end, haze density, (unused)
  // Low mist over water: density (per block, at the water), thickness
  // (blocks), drift speed, water level. Set per frame by main.js (denser at
  // dawn and dusk).
  uMist: { value: new THREE.Vector4(0, 3.5, 1, 24.9) },
  uUnderwater: { value: 0 },
  uWaterFogColor: { value: new THREE.Color(0.02, 0.1, 0.16) },
  uWaveStrength: { value: 1 },
  uCaustics: { value: 1 },
  // Wind: xy = direction it blows toward (unit, world x/z), z = strength
  // (about 0.2 calm to 1.4 stormy), w = gust phase. Set by sky.js; moves
  // leaves, plants and the water's waves.
  uWind: { value: new THREE.Vector4(0.8, 0.6, 0.6, 0) },
  // Under-water fog density per block (how far you can see when submerged).
  uUnderwaterFog: { value: 0.03 },
  // Sun shadows (see SUN_SHADOW): filter radius in shadow-map texels for
  // cascades 0-2, and the blocker-search radius for cascade 0 (w);
  // penumbra texels per unit of depth difference (contact-hardening soft
  // shadows); quality 1 = 6 taps, 2 = 12 taps, 3 = soft penumbrae (PCSS).
  uCascadeSoft: { value: new THREE.Vector4(1, 1, 1, 8) },
  uPcssScale: { value: 0 },
  uShadowQuality: { value: 1 },
};

// Wind sway shared by leaves, plants and the shadow pass: layered waves that
// travel along the wind direction, with slow gusts, scaled by strength.
// Returns a world-space offset for a point that sways fully.
export const WIND_GLSL = /* glsl */ `
uniform vec4 uWind;
vec3 windSway(vec3 p, float t) {
  vec2 d = uWind.xy;
  float along = dot(p.xz, d);
  float gust = 0.6 + 0.4 * sin(t * 0.31 - along * 0.045 + uWind.w) * sin(t * 0.17 + along * 0.02);
  float w = sin(t * 1.6 - along * 0.55 + p.x * 0.13) * 0.5
          + sin(t * 2.5 - along * 0.3 + p.z * 0.61) * 0.32
          + sin(t * 5.1 + p.x * 1.7 + p.z * 1.3) * 0.14;
  float s = uWind.z * (0.55 + 0.45 * gust);
  // Leaning with the wind, and flutter around that.
  vec2 lean = d * (0.35 + 0.65 * (w * 0.5 + 0.5)) * s;
  vec2 flutter = vec2(-d.y, d.x) * w * 0.35 * s;
  return vec3(lean.x + flutter.x, w * 0.12 * s, lean.y + flutter.y);
}
`;

export const WORLD_COMMON = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyGlow;
uniform vec3 uSunGlowColor;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uTorchColor;
uniform float uTime;
uniform float uNight;
uniform float uNightVision;
uniform float uEyeSky;
uniform vec4 uFog;
uniform vec4 uMist;
uniform float uUnderwater;
uniform vec3 uWaterFogColor;
uniform float uWaveStrength;
uniform float uUnderwaterFog;

// Sky radiance in direction dir (no sun disc, moon or stars).
vec3 skyColor(vec3 dir) {
  float h = dir.y;
  float up = max(h, 0.0);
  vec3 col = mix(uSkyHorizon, uSkyZenith, pow(up, 0.5));
  col = mix(col, uSkyHorizon * 0.55, clamp(-h * 2.5, 0.0, 1.0));
  float mu = dot(dir, uSunDir);
  float band = exp(-abs(h) * 5.0);
  float toward = pow(max(mu, 0.0), 2.0) * 0.75 + (mu * 0.5 + 0.5) * 0.25;
  col += uSkyGlow * band * toward;
  float sunUp = smoothstep(-0.12, 0.08, uSunDir.y);
  col += uSunGlowColor * (pow(max(mu, 0.0), 10.0) * 0.1 + pow(max(mu, 0.0), 150.0) * 0.45) * sunUp;
  return col;
}

// Average density along the segment between heights y0 and y1 of a fog
// that is 1 at the base height and below and falls off exponentially above
// it (scale height: scale): exact for the exponential part, so thin layers of haze or
// mist look right from any height.
float heightFog(float y0, float y1, float base, float scale) {
  float a = max(y0 - base, 0.0) / scale;
  float b = max(y1 - base, 0.0) / scale;
  float d = b - a;
  if (abs(d) < 1e-3) return exp(-a);
  return (exp(-a) - exp(-b)) / d;
}

// Smooth value noise for drifting patches of mist.
float hazeHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float hazeNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hazeHash(i);
  float b = hazeHash(i + vec2(1.0, 0.0));
  float c = hazeHash(i + vec2(0.0, 1.0));
  float d = hazeHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Fades a world-space point into the atmosphere (or underwater murk):
//   aerial perspective: haze that is thickest low down and thins with
//     height, colored like the sky toward the horizon and glowing warmer
//     toward the sun (forward scattering);
//   low mist: a thin, drifting layer hugging the water, denser at dawn and
//     dusk (uMist);
//   and the fog wall at the render distance.
// (Round 12) sky: the point's voxel sky light. The haze and mist are sky
// light scattered by the air, so they only glow where the air is out under
// the sky: not between a viewer in a cave and the cave's rock (there the
// fog wall fades to darkness, not to the sky).
vec3 applyFogLit(vec3 color, vec3 worldPos, float sky) {
  vec3 d = worldPos - cameraPosition;
  float dist = length(d);
  if (uUnderwater > 0.5) {
    // Murky water: brighter looking up toward the surface, glowing toward
    // the sun (light scattered forward by the water).
    vec3 dir = d / max(dist, 0.001);
    vec3 murk = uWaterFogColor * (0.75 + 1.6 * smoothstep(-0.3, 0.95, dir.y));
    murk += uWaterFogColor * vec3(1.2, 1.6, 1.3) * pow(max(dot(dir, uLightDir), 0.0), 6.0) * 2.0 * smoothstep(-0.05, 0.1, uLightDir.y) * uEyeSky;
    return mix(color, murk, 1.0 - exp(-dist * uUnderwaterFog));
  }
  vec3 dir = d / max(dist, 0.001);
  float airLit = max(smoothstep(0.1, 0.6, sky), uEyeSky);
  float edge = smoothstep(uFog.x, uFog.y, dist);
  float haze = (1.0 - exp(-dist * uFog.z * heightFog(cameraPosition.y, worldPos.y, 24.0, 40.0))) * 0.62 * airLit;
  float f = 1.0 - (1.0 - edge) * (1.0 - haze);
  vec3 fogCol = skyColor(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.35 + 0.02, dir.z)));
  float mu = max(dot(dir, uSunDir), 0.0);
  float sunUp = smoothstep(-0.05, 0.1, uSunDir.y);
  fogCol += uSunGlowColor * (pow(mu, 6.0) * 0.22 + pow(mu, 32.0) * 0.3) * sunUp;
  color = mix(color, fogCol * airLit, clamp(f, 0.0, 1.0));
  if (uMist.x > 0.0 && airLit > 0.0) {
    vec2 drift = vec2(uTime * 0.012, uTime * 0.007) * uMist.z;
    float patches = 0.35 + 1.3 * hazeNoise(mix(cameraPosition.xz, worldPos.xz, 0.7) * 0.05 + drift);
    float mist = 1.0 - exp(-dist * uMist.x * patches * heightFog(cameraPosition.y, worldPos.y, uMist.w, uMist.y));
    vec3 mistCol = mix(uSkyHorizon, vec3(1.0), 0.3) * (0.3 + 0.7 * (1.0 - uNight)) + uSunGlowColor * pow(mu, 4.0) * 0.45 * sunUp;
    color = mix(color, mistCol, clamp(mist * (1.0 - edge) * airLit, 0.0, 0.8));
  }
  return color;
}
vec3 applyFog(vec3 color, vec3 worldPos) {
  return applyFogLit(color, worldPos, 1.0);
}

// Converts a 0-1 light level to brightness (gentle falloff, like classic voxel lighting).
float skyCurve(float l) { return pow(l, 1.7); }
// Classic voxel-game light curve: bright near the source, falling off fast.
float torchCurve(float l) { return l / (4.0 - 3.0 * l); }

// How much the shadow map can be trusted here: 1 well inside the shadow
// camera's frustum, fading to 0 at its edges and beyond (and 0 when there
// are no shadow maps at all, as on the Low preset).
float shadowCoverage() {
  #if defined(WORLD_LIT) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    // The largest (last) cascade reaches farthest.
    vec4 sc = vDirectionalShadowCoord[NUM_DIR_LIGHT_SHADOWS - 1];
    vec3 c = sc.xyz / sc.w;
    vec2 e = min(c.xy, 1.0 - c.xy);
    return smoothstep(0.0, 0.06, min(e.x, e.y)) * step(c.z, 1.0);
  #else
    return 0.0;
  #endif
}

// (Round 12) Whether a surface can see the sky at all, from its voxel sky
// light (0-1): none from about sky light 3 down, all from 9 up (a cave mouth,
// a room by its window, the ground under trees keep their sun).
float skyGate(float sky) {
  return smoothstep(0.2, 0.6, sky);
}

// How much direct sun (or moon) light reaches a surface. The shadow map
// decides where it covers the scene; beyond it, the voxel sky light stands
// in, so distant caves and overhangs stay dark. (Round 12) And never where
// the sky can't be seen (skyGate): the shadow map alone let the sun and
// moon onto cave rock deep underground, and through the seams along the
// edges of faces (it only holds the faces turned away from the light, which
// leave cracks where two faces meet), lighting thin lines along a cave's
// corners and the rims of its walls.
float sunVisibility(float sky, float shadow) {
  float skyVis = smoothstep(0.55, 0.95, clamp(sky, 0.0, 1.0));
  return mix(skyVis, shadow, shadowCoverage()) * skyGate(sky);
}

// sky / blk: voxel sky and block light (0-1) at the surface; ao: ambient
// occlusion (0 = fully occluded corner, 1 = open); shadow: the shadow map.
vec3 worldLighting(vec3 N, float sky, float blk, float ao, float shadow) {
  // Interpolated light values can overshoot their 0-1 range (MSAA shades
  // edge pixels outside thin triangles): clamp, or pow() and the torch
  // curve turn them into NaN / infinity.
  sky = clamp(sky, 0.0, 1.0);
  blk = clamp(blk, 0.0, 1.0);
  ao = clamp(ao, 0.0, 1.0);
  float ndl = max(dot(N, uLightDir), 0.0);
  // Ambient occlusion only darkens ambient light: in sunlight, a corner
  // isn't darker, it's only darker in the shade.
  vec3 direct = uLightColor * ndl * sunVisibility(sky, shadow);
  vec3 hemi = mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5);
  float aoF = 0.32 + 0.68 * ao;
  // (Round 11: Night Vision lifts the darkest light to a bright floor.)
  // (Round 12) The floor: unlit rock stays faintly visible, as vanilla's light
  // level 0 at its default brightness (not pitch black); out under the sky
  // the sky's own light takes over (and the sun keeps its AO-free shading).
  vec3 floorLight = vec3(0.075, 0.078, 0.095) * (1.0 - skyGate(sky)) + vec3(0.006, 0.007, 0.01);
  vec3 indirect = (max(hemi * skyCurve(sky) + uTorchColor * torchCurve(blk), vec3(0.42 * uNightVision)) + floorLight) * aoF;
  // Slight per-axis shading so walls in full shade still read as distinct faces.
  return (direct + indirect) * (1.0 - abs(N.x) * 0.07);
}
`;

// Dynamic point lights (the Blast Orb glow and explosion flash) via three's
// own point-light uniforms; the light count never changes at runtime.
const POINT_LIGHTS = /* glsl */ `
#if NUM_POINT_LIGHTS > 0
vec3 pointLighting(vec3 N, vec3 viewPos) {
  vec3 sum = vec3(0.0);
  vec3 nv = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    vec3 lv = pointLights[i].position - viewPos;
    float d = length(lv);
    float att = getDistanceAttenuation(d, pointLights[i].distance, pointLights[i].decay);
    sum += pointLights[i].color * att * max(dot(nv, lv / max(d, 1e-4)), 0.0);
  }
  return sum * RECIPROCAL_PI;
}
#endif
`;

// Cascaded sun shadows. The sun has up to three shadow maps of growing
// size around the player (graphics.js / sky.js); each fragment uses the
// finest one that covers it, blending into the next near its edge. Edges
// are filtered over a rotated Poisson disc; on the soft quality, the
// finest cascade first searches for the occluder and widens the filter
// with its distance (percentage-closer soft shadows), so a shadow is crisp
// where an object meets the ground and soft farther away.
const SUN_SHADOW = /* glsl */ `
// (Round 12) How much of the lights' depth bias a shader takes (see the
// chunk shader: none to speak of for solid terrain).
#ifndef SHADOW_BIAS_SCALE
  #define SHADOW_BIAS_SCALE 1.0
#endif
uniform vec4 uCascadeSoft;
uniform float uPcssScale;
uniform float uShadowQuality;
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
const vec2 POISSON16[16] = vec2[16](
  vec2(-0.94201624, -0.39906216), vec2(0.94558609, -0.76890725), vec2(-0.09418410, -0.92938870), vec2(0.34495938, 0.29387760),
  vec2(-0.91588581, 0.45771432), vec2(-0.81544232, -0.87912464), vec2(-0.38277543, 0.27676845), vec2(0.97484398, 0.75648379),
  vec2(0.44323325, -0.97511554), vec2(0.53742981, -0.47373420), vec2(-0.26496911, -0.41893023), vec2(0.79197514, 0.19090188),
  vec2(-0.24188840, 0.99706507), vec2(-0.81409955, 0.91437590), vec2(0.19984126, 0.78641367), vec2(0.14383161, -0.14100790));

float shadowDepth(sampler2D map, vec2 uv) {
  return unpackRGBAToDepth(texture2D(map, uv));
}

mat2 shadowRotation() {
  // Interleaved gradient noise: a different disc rotation per pixel turns
  // banding into fine grain.
  float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

float shadowPCF(sampler2D map, vec2 texel, vec3 c, float radius, mat2 rot) {
  int taps = uShadowQuality > 1.5 ? (uShadowQuality > 2.5 ? 16 : 12) : 6;
  float lit = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= taps) break;
    lit += step(c.z, shadowDepth(map, c.xy + rot * POISSON16[i] * radius * texel));
  }
  return lit / float(taps);
}

float shadowSoft(sampler2D map, vec2 texel, vec3 c, mat2 rot) {
  float search = uCascadeSoft.w;
  float sum = 0.0;
  float n = 0.0;
  for (int i = 0; i < 16; i++) {
    float d = shadowDepth(map, c.xy + rot * POISSON16[i] * search * texel);
    if (d < c.z) {
      sum += d;
      n += 1.0;
    }
  }
  if (n < 0.5) return 1.0;
  float radius = clamp((c.z - sum / n) * uPcssScale, uCascadeSoft.x, search);
  return shadowPCF(map, texel, c, radius, rot);
}

// 1 well inside cascade i's map, fading to 0 at its edges.
float cascadeFade(vec3 c) {
  vec2 e = min(c.xy, 1.0 - c.xy);
  return smoothstep(0.0, 0.07, min(e.x, e.y)) * step(c.z, 1.0);
}

#define SUN_CASCADE(i, soft) { \
  vec4 sc = vDirectionalShadowCoord[i]; \
  vec3 c = sc.xyz / sc.w; \
  c.z += directionalLightShadows[i].shadowBias * SHADOW_BIAS_SCALE; \
  float f = cascadeFade(c) * weight; \
  if (f > 0.0) { \
    vec2 texel = 1.0 / directionalLightShadows[i].shadowMapSize; \
    float s = (soft) ? shadowSoft(directionalShadowMap[i], texel, c, rot) : shadowPCF(directionalShadowMap[i], texel, c, uCascadeSoft[i], rot); \
    result += s * f; \
    weight -= f; \
  } \
}

float sunShadow() {
  mat2 rot = shadowRotation();
  float result = 0.0;
  float weight = 1.0; // not yet covered by a finer cascade
  SUN_CASCADE(0, uShadowQuality > 2.5)
  #if NUM_DIR_LIGHT_SHADOWS > 1
    if (weight > 0.0) SUN_CASCADE(1, false)
  #endif
  #if NUM_DIR_LIGHT_SHADOWS > 2
    if (weight > 0.0) SUN_CASCADE(2, false)
  #endif
  // Beyond every cascade: lit here; worldLighting falls back to the voxel
  // sky light there (shadowCoverage).
  return result + weight;
}
#else
float sunShadow() { return 1.0; }
#endif
`;

// (Round 12) The sun's shadow-map coordinates, interpolated at the centroid
// (inside the face) as the voxel light is: with MSAA, a pixel on a face's
// edge is shaded at its centre, which may lie past the face, and the
// coordinates carried on past it reached into the rock behind, where the
// shadow map (holding only the faces turned away from the sun) has nothing:
// a thin lit line along every edge of a shaded room or cave, by day and
// (the moon) by night. Every world shader's vertex and fragment stage use
// these two in place of three's own.
const centroidShadow = (chunk) => chunk.replace(/varying vec4 vDirectionalShadowCoord/g, "centroid varying vec4 vDirectionalShadowCoord");
const SHADOW_PARS_VERTEX = centroidShadow(THREE.ShaderChunk.shadowmap_pars_vertex);
const SHADOW_PARS_FRAGMENT = centroidShadow(THREE.ShaderChunk.shadowmap_pars_fragment);
if (!SHADOW_PARS_VERTEX.includes("centroid") || !SHADOW_PARS_FRAGMENT.includes("centroid")) throw new Error("three's shadow-map varyings have moved");

const FRAGMENT_LIGHT_INCLUDES = /* glsl */ `
#define WORLD_LIT
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
${SHADOW_PARS_FRAGMENT}
${SUN_SHADOW}
`;

// (Round 12) The block textures come in pages of TILE_PAGE layers (one
// texture array each: 256 is all WebGL2 promises in one; textures.js).
// A shader reads layer l through atlasTex (and reliefTex / reliefTexLod),
// which pick its page: one branch, the same across a face (its layer is),
// none at all with one page. ATLAS_PAGES (a define) is how many there are.
function pagedSampler(name, fn, lod) {
  const args = lod ? "vec3 uvw, float lod" : "vec3 uvw";
  const call = (u, q) => (lod ? `textureLod(${u}, ${q}, lod)` : `texture(${u}, ${q})`);
  return /* glsl */ `
vec4 ${fn}(${args}) {
  #if ATLAS_PAGES > 1
    float page = floor((uvw.z + 0.5) * ${(1 / TILE_PAGE).toFixed(8)});
    if (page > 0.5) {
      vec3 q = vec3(uvw.xy, uvw.z - page * ${TILE_PAGE.toFixed(1)});
      #if ATLAS_PAGES > 3
        if (page > 2.5) return ${call(name + "3", "q")};
      #endif
      #if ATLAS_PAGES > 2
        if (page > 1.5) return ${call(name + "2", "q")};
      #endif
      return ${call(name + "1", "q")};
    }
  #endif
  return ${call(name, "uvw")};
}
`;
}
function pagedUniforms(name) {
  let s = `uniform highp sampler2DArray ${name};\n`;
  for (let p = 1; p < 4; p++) s += `#if ATLAS_PAGES > ${p}\nuniform highp sampler2DArray ${name}${p};\n#endif\n`;
  return s;
}
const ATLAS_GLSL = /* glsl */ `
#ifndef ATLAS_PAGES
  #define ATLAS_PAGES 1
#endif
${pagedUniforms("uAtlas")}
${pagedSampler("uAtlas", "atlasTex", false)}
`;
const RELIEF_GLSL = /* glsl */ `
${pagedUniforms("uRelief")}
${pagedSampler("uRelief", "reliefTex", false)}
${pagedSampler("uRelief", "reliefTexLod", true)}
`;

// The uniforms and define for a texture's pages (`texture.userData.pages`,
// textures.js; a texture without them is its own only page), into `uniforms`
// and `defines`.
function bindPages(uniforms, defines, name, texture) {
  const pages = texture?.userData?.pages || [texture];
  uniforms[name] = { value: pages[0] };
  for (let p = 1; p < pages.length; p++) uniforms[name + p] = { value: pages[p] };
  defines.ATLAS_PAGES = Math.max(defines.ATLAS_PAGES || 1, pages.length);
}

// (Round 12) Flipbook tiles (fire: js/content/base.js TILE_FLIPBOOKS): a
// face the mesher marked (FLAG.ANIM, its flipbook in aExtra.y) shows the
// running frame, picked in the vertex shader (uFlipbook[k]: the first
// frame's layer, frames, frames a second).
const FLIPBOOK_GLSL = /* glsl */ `
#ifndef FLIPBOOKS
  #define FLIPBOOKS 0
#endif
#if FLIPBOOKS > 0
uniform vec4 uFlipbook[FLIPBOOKS];
float flipbookLayer(float layer, int flags, float k) {
  if ((flags & 32) == 0) return layer;
  vec4 fb = uFlipbook[clamp(int(k + 0.5), 0, FLIPBOOKS - 1)];
  return fb.x + mod(floor(uTime * fb.z), fb.y);
}
#else
float flipbookLayer(float layer, int flags, float k) { return layer; }
#endif
`;
function bindFlipbooks(uniforms, defines, atlas) {
  const fbs = atlas?.userData?.flipbooks || [];
  defines.FLIPBOOKS = fbs.length;
  if (fbs.length) uniforms.uFlipbook = { value: fbs.map((f) => new THREE.Vector4(f.layer, f.frames, f.fps, 0)) };
}

// ---------------------------------------------------------------------------
// Terrain (opaque + cutout)
// ---------------------------------------------------------------------------

const chunkVertex = /* glsl */ `
attribute vec4 aData;  // normal*4+ao, sky*17, block*17, flags
attribute vec4 aExtra; // texture layer (low byte), water depth*16, tint, texture layer (high byte)
varying vec3 vTexCoord;
varying vec3 vWorldPos;
varying vec3 vNormal;
centroid varying vec2 vLight;
centroid varying float vAo;
flat varying float vFlags;
flat varying float vFace;
flat varying float vTint;
varying vec3 vViewPosition;
#ifdef LAVA
  varying vec2 vLavaFlow;
#endif
uniform float uTime;
uniform float uWaveStrength;
#include <common>
${SHADOW_PARS_VERTEX}
${WIND_GLSL}
${FLIPBOOK_GLSL}

const vec3 FACE_NORMALS[6] = vec3[6](
  vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0),
  vec3(0.0, -1.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 0.0, -1.0));

vec3 windOffset(vec3 p) {
  return windSway(p, uTime) * 0.11 * uWaveStrength;
}

void main() {
  float packedNA = aData.x;
  int ni = int(packedNA * 0.25 + 0.01);
  float ao = packedNA - float(ni) * 4.0;
  int flags = int(aData.w + 0.5);
  vec3 objectNormal = FACE_NORMALS[ni];
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  if ((flags & 1) != 0) worldPosition.xyz += windOffset(worldPosition.xyz);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  vec3 transformedNormal = normalMatrix * objectNormal;
  // (Round 12) Away from the open sky (a cave mouth, a room, under an
  // overhang) the shadow lookup starts a tenth of a block off the face: the
  // shadow map holds only the faces turned away from the sun, so where a
  // wall meets a ceiling the filter's taps reached past the ceiling's edge
  // into the rock, where nothing is stored, and lit a thin line along it.
  // Under the open sky (sky light 15) nothing changes.
  vec4 litPosition = worldPosition;
  {
    vec4 worldPosition = litPosition + vec4(objectNormal * (0.1 * (1.0 - smoothstep(0.87, 1.0, aData.y / 255.0))), 0.0);
    #include <shadowmap_vertex>
  }
  vTexCoord = vec3(uv, flipbookLayer(aExtra.x + aExtra.w * 256.0, flags, aExtra.y)); // (the layer in two bytes)
  #ifdef LAVA
    // (Round 14) Lava's flow (mesher.js lavaCornerFlow), per vertex so it
    // varies smoothly across cells: a byte of 1 + direction (16, from +X
    // toward +Z) + 16 x speed (1-14), 0 still; down the sides (a fall).
    vLavaFlow = vec2(0.0);
    if (ni == 2) {
      float k = aExtra.y - 1.0;
      if (k > -0.5) {
        float a = mod(k, 16.0) * 0.39269908;
        vLavaFlow = vec2(cos(a), sin(a)) * floor(k / 16.0 + 0.01) / 14.0;
      }
    } else if (ni != 3) vLavaFlow = vec2(0.0, -1.0);
  #endif
  vWorldPos = worldPosition.xyz;
  vNormal = objectNormal;
  vLight = aData.yz / 255.0;
  vAo = ao / 3.0;
  vFlags = aData.w;
  vFace = float(ni);
  vTint = aExtra.z / 255.0;
  vViewPosition = -mvPosition.xyz;
}
`;

// (Round 14) Lava: a molten surface under a dark crust that drifts with the
// flow and breaks into plates, their cracks glowing from dull red through
// orange to yellow-white (HDR: the hot parts bloom), wider and brighter in
// slow hot swells; thin lava at a flow's end crusts over more, a fall runs
// with bright molten streaks, a rim glows where the lava meets a block, and
// a few embers twinkle in the crust. Opaque, like vanilla's (you can't see
// into it): the depth is in the glow. Procedural in world space, so it runs
// on from cell to cell and chunk to chunk; on a flowing surface the crust
// rides the flow field (mesher.js lavaCornerFlow) as a flow map: two layers
// sliding along it, each starting over while the other shows, so it never
// stretches with time. The crust takes the world's light (its plates' domes
// catch the sun on High and Ultra). Low: no embers, one octave of swell.
const LAVA_GLSL = /* glsl */ `
// Hash without sine (stays stable at large world coordinates).
vec2 lavaHash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float lavaHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float lavaNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lavaHash(i), lavaHash(i + vec2(1.0, 0.0)), f.x), mix(lavaHash(i + vec2(0.0, 1.0)), lavaHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// The crust's plates: cells around points that wander slowly. x: the
// distance to the nearest crack between two plates (F2 - F1); y: the
// plate's own random value.
vec2 lavaPlates(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  float id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 h = lavaHash2(i + g);
      vec2 r = g + 0.12 + 0.76 * h + 0.12 * sin(t * (0.21 + 0.17 * h.yx) + 6.2831 * h) - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = h.x;
      } else if (d < d2) d2 = d;
    }
  }
  return vec2(sqrt(d2) - sqrt(d1), id);
}
// Heat (0-1) of one layer of plates at p: the cracks between them, their
// glow reaching into the plates (width; each plate a little hotter or
// cooler than the next). dome: the plate's surface (0 in a crack, 1 on its
// crown), for the relief.
float lavaHeat(vec2 p, float t, float width, out float dome) {
  // (warped, so the cracks wander instead of running straight)
  p += vec2(lavaNoise(p * 0.6 + t * 0.03), lavaNoise(p.yx * 0.6 - t * 0.025)) * 1.1;
  vec2 c = lavaPlates(p, t);
  float w = width * (0.6 + 0.8 * c.y);
  dome = smoothstep(0.0, w * 1.5 + 0.12, c.x);
  float crack = 1.0 - smoothstep(0.0, w, c.x);
  return crack * crack * (3.0 - 2.0 * crack);
}
// Glowing rock and molten lava by heat: dull red, orange, yellow-white (HDR).
vec3 lavaGlow(float T) {
  vec3 c = vec3(0.4, 0.042, 0.006) * smoothstep(0.04, 0.3, T);
  c = mix(c, vec3(1.6, 0.33, 0.03), smoothstep(0.25, 0.65, T));
  return mix(c, vec3(3.4, 1.55, 0.36), smoothstep(0.72, 1.0, T));
}
vec3 lavaColor(float dist) {
  int face = int(vFace + 0.5);
  float t = uTime;
  bool top = face == 2;
  bool side = face != 2 && face != 3;
  bool fine = uWaveStrength > 0.5;
  vec2 p0 = side ? vec2(face < 2 ? vWorldPos.z : vWorldPos.x, vWorldPos.y) : vWorldPos.xz;
  // (on a grid of sixteenths of a block up close: pixels, like the blocks around it)
  float px = length(fwidth(p0));
  vec2 p = px < 0.03 ? (floor(p0 * 16.0) + 0.5) / 16.0 : p0;
  // Slow swells of hotter lava drifting across it.
  float swell = lavaNoise(p * 0.23 + vec2(t * 0.031, -t * 0.023));
  if (fine) swell = swell * 0.65 + lavaNoise(p * 0.71 - vec2(t * 0.047, t * 0.036)) * 0.35;
  float hot = smoothstep(0.3, 0.75, swell);
  // (the surface's height in its cell: a flow's thin end crusts over)
  float level = vWorldPos.y - floor(vWorldPos.y - 0.01);
  float thin = top ? 1.0 - smoothstep(0.3, 0.75, level) : 0.0;
  float fl = length(vLavaFlow);
  float width = mix(0.2, 0.62, hot) * (1.0 - 0.45 * thin) + fl * 0.15;
  float heat;
  float dome;
  if (side) {
    // A fall: mostly molten, the crust torn into streaks pouring down it at
    // a block and a half a second.
    heat = lavaHeat(vec2(p.x * 1.4, (p.y + t * 1.5) * 0.35), t, width + 0.4, dome);
  } else if (fl < 0.02) {
    heat = lavaHeat(p * 1.5, t, width, dome);
  } else {
    // (the phase offset by a smooth noise, so the layers don't all restart at once)
    float ph = t * 0.2 + lavaNoise(p * 0.45) * 0.7;
    float f0 = fract(ph);
    vec2 move = vLavaFlow * 1.5 * 0.9 / 0.2; // (0.9 blocks a second at full flow)
    float d0;
    float d1;
    float h0 = lavaHeat(p * 1.5 - move * f0, t, width, d0);
    float h1 = lavaHeat(p * 1.5 - move * fract(ph + 0.5) + vec2(0.37, 0.61), t, width, d1);
    float w = abs(2.0 * f0 - 1.0);
    heat = mix(h0, h1, w);
    dome = mix(d0, d1, w);
  }
  // The molten lava churns (brighter and darker currents in it); the
  // hottest only in the swells.
  heat *= 0.72 + 0.2 * hot + 0.16 * lavaNoise(p * 3.1 + vec2(t * 0.4, -t * 0.3));
  heat = max(heat, 0.1 * (1.0 - thin)); // (the crust's dull red undertone)
  // Far off, the cracks are finer than a pixel: the swells' glow.
  float far = smoothstep(0.2, 0.6, px * 1.5);
  heat = mix(heat, mix(0.36, 0.66, hot), far);
  dome = mix(dome, 0.6, far);
  if (fine) {
    // Embers twinkling in the crust.
    float e = lavaHash(floor(p0 * 16.0) + 17.0);
    float tw = pow(max(sin(t * (1.1 + e * 2.3) + e * 71.0), 0.0), 8.0);
    heat = max(heat, step(0.985, e) * tw * 0.75 * (1.0 - far) * dome);
  }
  if (top) {
    // The rim: brighter where the lava meets a block (its shore edges, mesher.js).
    int m = int(vTint * 255.0 + 0.5);
    vec2 f = fract(vWorldPos.xz);
    vec2 g = 1.0 - f;
    float d = 1.0;
    if ((m & 1) != 0) d = min(d, g.x);
    if ((m & 2) != 0) d = min(d, f.x);
    if ((m & 4) != 0) d = min(d, g.y);
    if ((m & 8) != 0) d = min(d, f.y);
    if ((m & 16) != 0) d = min(d, length(g));
    if ((m & 32) != 0) d = min(d, length(vec2(f.x, g.y)));
    if ((m & 64) != 0) d = min(d, length(f));
    if ((m & 128) != 0) d = min(d, length(vec2(g.x, f.y)));
    float lick = 0.05 * sin(p.x * 5.3 + p.y * 4.1 + t * 1.7);
    heat = max(heat, (1.0 - smoothstep(0.0, 0.18, d + lick)) * 0.8);
  }
  vec3 N = vNormal;
  #ifdef USE_NORMALMAP
    // The plates' domes catch the light (a bump from the screen-space slope
    // of their height), fading out with distance.
    vec3 dpx = dFdx(vWorldPos);
    vec3 dpy = dFdy(vWorldPos);
    vec3 r1 = cross(dpy, N);
    vec3 r2 = cross(N, dpx);
    float det = dot(dpx, r1);
    vec3 grad = sign(det) * (dFdx(dome) * r1 + dFdy(dome) * r2);
    N = normalize(abs(det) * N - grad * 0.07 * (1.0 - far));
  #endif
  float shadow = sunShadow();
  // (its own glow lights the crust only a little: the cracks are the light)
  vec3 light = worldLighting(N, vLight.x, vLight.y * 0.4, 1.0, shadow);
  // Basalt: near black, rough, a little red.
  float grain = lavaHash(floor(p0 * 16.0));
  vec3 crust = vec3(0.04, 0.032, 0.03) * (0.5 + 0.35 * dome + 0.45 * grain);
  vec3 color = crust * light * (1.0 - smoothstep(0.2, 0.55, heat));
  return color + lavaGlow(heat) * uEmissiveBoost * 0.25;
}
`;

const chunkFragment = /* glsl */ `
#ifndef CUTOUT
  // (Round 12) Solid terrain takes a tenth of the shadow's depth bias (about
  // a hundredth of a block). The shadow map holds only the faces turned away
  // from the sun, so a lit face never meets its own depth there (the bias
  // guards against that); the full bias, a tenth of a block, let the sun
  // under every ceiling: a lit line along the top of a shaded wall, in a
  // cave mouth, a room, under an overhang.
  #define SHADOW_BIAS_SCALE 0.1
#endif
${ATLAS_GLSL}
${RELIEF_GLSL}
uniform float uEmissiveBoost;
uniform float uCaustics;
varying vec3 vTexCoord;
varying vec3 vWorldPos;
varying vec3 vNormal;
centroid varying vec2 vLight;
centroid varying float vAo;
flat varying float vFlags;
flat varying float vFace;
flat varying float vTint;
varying vec3 vViewPosition;
#ifdef LAVA
  varying vec2 vLavaFlow;
#endif
${FRAGMENT_LIGHT_INCLUDES}
${WORLD_COMMON}
${POINT_LIGHTS}

#ifdef USE_NORMALMAP
// Directions of increasing u and v on each face (see mesher.js FACE_DEFS),
// so the relief map's tangent-space normals turn into world normals.
const vec3 FACE_T[6] = vec3[6](vec3(0.0, 0.0, -1.0), vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0),
  vec3(1.0, 0.0, 0.0), vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0));
const vec3 FACE_B[6] = vec3[6](vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, -1.0),
  vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0));

// Parallax occlusion mapping: steps into the height field along the view
// ray (tangent space, vts) and returns where it enters the surface.
vec2 parallaxUv(vec3 uvw, vec3 vts, float depthScale) {
  float steps = mix(28.0, 10.0, clamp(vts.z, 0.0, 1.0));
  float layer = 1.0 / steps;
  vec2 delta = vts.xy / max(vts.z, 0.2) * depthScale * layer;
  // The march must stay on this face's own tile: with repeat wrapping it
  // used to step past the tile's edge into its opposite side, so the bottom
  // rows of a side face showed (and were shaded by) the tile's top rows.
  vec2 lo = vec2(0.5 / 32.0);
  vec2 hi = vec2(1.0 - 0.5 / 32.0);
  vec2 uv = clamp(uvw.xy, lo, hi);
  float cur = 0.0;
  float depth = 1.0 - reliefTexLod(vec3(uv, uvw.z), 0.0).b;
  for (int i = 0; i < 28; i++) {
    if (float(i) >= steps || cur >= depth) break;
    uv = clamp(uv - delta, lo, hi);
    cur += layer;
    depth = 1.0 - reliefTexLod(vec3(uv, uvw.z), 0.0).b;
  }
  // Refine between the last two steps.
  vec2 prev = clamp(uv + delta, lo, hi);
  float after = depth - cur;
  float before = (1.0 - reliefTexLod(vec3(prev, uvw.z), 0.0).b) - (cur - layer);
  float w = clamp(after / (after - before + 1e-5), 0.0, 1.0);
  return mix(uv, prev, w);
}
#endif

// Animated caustic network (thin bright lines), for surfaces under water.
// Domain-warped sine interference; bounded to [0, 1] by construction.
float caustics(vec2 p, float t) {
  vec2 q = p;
  for (int n = 0; n < 3; n++) {
    float fn = float(n);
    q += vec2(sin(q.y * 1.3 + t * 0.9 + fn), cos(q.x * 1.1 - t * 0.8 + fn * 1.7)) * 0.45;
  }
  float v = sin(q.x * 2.0) * sin(q.y * 2.0);
  return pow(1.0 - abs(v), 12.0);
}

#ifdef LAVA
${LAVA_GLSL}
#endif

void main() {
  float dist = length(vViewPosition);
  #ifdef LAVA
    // (Round 14) Lava (the flowing tile, FLAG.FLOW): its own look
    // (LAVA_GLSL), in its own material (the chunk's lava group, see
    // mesher.js GeoBuilder.quad): the rest of the terrain doesn't carry it.
    gl_FragColor = vec4(applyFogLit(lavaColor(dist), vWorldPos, vLight.x), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  #else
  vec3 uvw = vTexCoord;
  vec3 N = vNormal;
  int flags = int(vFlags + 0.5);
  #ifdef USE_NORMALMAP
    int fi = int(vFace + 0.5);
    vec3 T = FACE_T[fi];
    vec3 B = FACE_B[fi];
    vec3 V = normalize(cameraPosition - vWorldPos);
    #if defined(USE_POM) && !defined(CUTOUT)
      // Up close, pixels get real depth; faded out with distance.
      float pomFade = 1.0 - smoothstep(10.0, 20.0, dist);
      // (not on a flowing tile: its world-space uv runs off the tile, which the march keeps to)
      if (pomFade > 0.0 && (flags & 64) == 0) uvw.xy = parallaxUv(uvw, vec3(dot(V, T), dot(V, B), dot(V, N)), 0.065 * pomFade);
    #endif
  #endif
  #ifdef CUTOUT
    // (Round 12) Kept on the tile: at a face's very edge (and on the pixels
    // past it that MSAA shades) the texture wrapped round to the tile's far
    // side, a bright line of a fire's or a plant's bottom row along its top.
    if ((flags & 64) == 0) uvw.xy = clamp(uvw.xy, 0.0, 0.99998);
  #endif
  vec4 tex = atlasTex(uvw);
  #ifdef CUTOUT
    // Thin cutout textures (grass, leaves) would dissolve at a distance as
    // mipmapping averages their alpha down; boost alpha with the mip level.
    vec2 tdx = dFdx(vTexCoord.xy * 32.0);
    vec2 tdy = dFdy(vTexCoord.xy * 32.0);
    float lod = 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy)));
    tex.a *= 1.0 + max(lod, 0.0) * 0.3;
    if (tex.a < 0.5) discard;
  #endif
  vec3 albedo = tex.rgb;
  // Natural color variation of leaves and grass (see mesher.js; 0.5 = none):
  // warmer, yellower one way, cooler and darker the other.
  albedo *= 1.0 + (vTint - 0.502) * vec3(0.34, 0.16, -0.3);
  #ifdef USE_NORMALMAP
    float shadow = sunShadow();
    // (Round 12) Only a face turned toward the sun (or moon) takes its light:
    // the relief tilts a face's pixels, and on a face turned away (which the
    // shadow map can't shade: it holds that very face) the ones tilted
    // toward the light glittered with sun and glints. Leaves and plants keep
    // their light from behind.
    if ((flags & 16) == 0) shadow *= smoothstep(0.0, 0.12, dot(vNormal, uLightDir));
  #else
    // (Perf) A face turned away from the sun gets no direct sunlight, the
    // only thing the shadow changes here: its shadow lookups (6-16 texture
    // reads a pixel) are skipped. Not for leaves and plants (lit through
    // from behind) or surfaces under water (caustics). Same picture.
    float shadow = (dot(vNormal, uLightDir) > 0.0 || (flags & 24) != 0) ? sunShadow() : 1.0;
  #endif
  #ifdef USE_NORMALMAP
    // Per-pixel relief: bumps catch and lose the light, with a specular
    // highlight whose sharpness follows the material's roughness.
    vec4 relief = reliefTex(uvw);
    vec2 nxy = (relief.xy * 2.0 - 1.0) * (1.0 - smoothstep(24.0, 56.0, dist));
    vec3 nts = vec3(nxy, sqrt(max(1.0 - dot(nxy, nxy), 0.0)));
    N = normalize(T * nts.x + B * nts.y + vNormal * nts.z);
  #endif
  vec3 light = worldLighting(N, vLight.x, vLight.y, vAo, shadow);
  #if NUM_POINT_LIGHTS > 0
    light += pointLighting(N, -vViewPosition);
  #endif
  vec3 color = albedo * light;
  #ifdef USE_NORMALMAP
    float rough = max(relief.a, 0.08);
    vec3 H = normalize(uLightDir + V);
    float ndh = max(dot(N, H), 0.0);
    float a2 = rough * rough * rough * rough;
    float dd = ndh * ndh * (a2 - 1.0) + 1.0;
    float lh = max(dot(uLightDir, H), 0.1);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    float spec = a2 / (3.14159 * dd * dd) * fres / (4.0 * lh * lh);
    color += uLightColor * spec * max(dot(N, uLightDir), 0.0) * sunVisibility(vLight.x, shadow) * dot(albedo, vec3(0.3, 0.5, 0.2)) * 2.0;
  #endif
  if ((flags & 16) != 0) {
    // Leaves and plants glow when the sun shines through them toward you.
    vec3 toEye = normalize(cameraPosition - vWorldPos);
    float through = pow(max(dot(-toEye, uLightDir), 0.0), 4.0);
    color += albedo * vec3(1.0, 1.05, 0.7) * uLightColor * through * sunVisibility(vLight.x, shadow) * 0.85;
  }
  if ((flags & 2) != 0) {
    // Glowing blocks: their bright texels emit light (HDR, picked up by bloom).
    float lum = max(albedo.r, max(albedo.g, albedo.b));
    color = mix(color, albedo * uEmissiveBoost, smoothstep(0.3, 0.85, lum));
  }
  if ((flags & 8) != 0 && uCaustics > 0.0) {
    float c = caustics(vWorldPos.xz * 0.6 + vWorldPos.y * 0.2, uTime * 0.7);
    color += albedo * uLightColor * c * shadow * 0.35 * uCaustics * smoothstep(0.2, 0.7, vLight.x);
  }
  color = applyFogLit(color, vWorldPos, vLight.x);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #endif
}
`;

// Shadow-map depth for cutout geometry: alpha-tested (so leaves and grass
// cast lacy shadows, not solid squares) and waving like the visible mesh.
const cutoutDepthVertex = /* glsl */ `
attribute vec4 aData;
attribute vec4 aExtra;
varying vec3 vTexCoord;
uniform float uTime;
uniform float uWaveStrength;
#include <common>
${WIND_GLSL}
${FLIPBOOK_GLSL}
vec3 windOffset(vec3 p) {
  return windSway(p, uTime) * 0.11 * uWaveStrength;
}
void main() {
  int flags = int(aData.w + 0.5);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  if ((flags & 1) != 0) worldPosition.xyz += windOffset(worldPosition.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
  vTexCoord = vec3(uv, flipbookLayer(aExtra.x + aExtra.w * 256.0, flags, aExtra.y)); // (the layer in two bytes)
}
`;

const cutoutDepthFragment = /* glsl */ `
${ATLAS_GLSL}
varying vec3 vTexCoord;
#include <common>
#include <packing>
void main() {
  if (atlasTex(vTexCoord).a < 0.5) discard;
  gl_FragColor = packDepthToRGBA(gl_FragCoord.z);
}
`;

// ---------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------

const waterVertex = /* glsl */ `
attribute vec4 aData;
attribute vec4 aExtra;
varying vec3 vWorldPos;
varying vec3 vNormal;
centroid varying vec2 vLight;
centroid varying float vDepth;
varying vec3 vViewPosition;
varying vec2 vUv;
flat varying float vHaze;
uniform float uTime;
uniform float uWaveStrength;
#include <common>
${SHADOW_PARS_VERTEX}

const vec3 FACE_NORMALS[6] = vec3[6](
  vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0),
  vec3(0.0, -1.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 0.0, -1.0));

float waveHeight(vec2 p, float t) {
  return (sin(p.x * 0.8 + t * 1.3) * 0.5 + sin(p.y * 0.65 - t * 1.05) * 0.5
        + sin((p.x + p.y) * 1.7 + t * 2.2) * 0.22) * 0.055 * uWaveStrength;
}

void main() {
  float packedNA = aData.x;
  int ni = int(packedNA * 0.25 + 0.01);
  int flags = int(aData.w + 0.5);
  vec3 objectNormal = FACE_NORMALS[ni];
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  // Keep in sync with js/water.js (surfaceHeight).
  if ((flags & 4) != 0) worldPosition.y += waveHeight(worldPosition.xz, uTime) - 0.06 * uWaveStrength;
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  vec3 transformedNormal = normalMatrix * objectNormal;
  #include <shadowmap_vertex>
  vWorldPos = worldPosition.xyz;
  vNormal = objectNormal;
  vLight = aData.yz / 255.0;
  vDepth = aExtra.y / 16.0;
  vViewPosition = -mvPosition.xyz;
  vUv = uv;
  vHaze = (flags & 128) != 0 ? 1.0 : 0.0; // (Round 14: the heat haze's sheet above lava, mesher.js)
}
`;

const waterFragment = /* glsl */ `
${ATLAS_GLSL}
uniform float uWaterLayer;
varying vec3 vWorldPos;
varying vec3 vNormal;
centroid varying vec2 vLight;
centroid varying float vDepth;
varying vec3 vViewPosition;
varying vec2 vUv;
flat varying float vHaze;
#ifdef WATER_SCREEN
  // The finished world image and depth behind the water (see postfx.js).
  uniform sampler2D tSceneColor;
  uniform sampler2D tSceneDepth;
  uniform vec2 uScreenSize;
  uniform float uCamNear;
  uniform float uCamFar;
  uniform mat4 uProjection; // three only declares projectionMatrix in vertex shaders
#endif
${FRAGMENT_LIGHT_INCLUDES}
${WORLD_COMMON}
${POINT_LIGHTS}

#ifdef WATER_SCREEN
// Distance along the view axis of a depth-buffer value.
float linearDepth(float d) {
  float z = d * 2.0 - 1.0;
  return 2.0 * uCamNear * uCamFar / (uCamFar + uCamNear - z * (uCamFar - uCamNear));
}

vec2 toScreen(vec3 viewPos) {
  vec4 c = uProjection * vec4(viewPos, 1.0);
  return c.xy / c.w * 0.5 + 0.5;
}

// (Round 14) Heat haze: a sheet a little above open lava (mesher.js
// emitLava) bends what is seen through it with rising, rippling heat, more
// the farther behind it the scene is (the far shore across a lava lake
// wavers; the lava right under it hardly moves), faded out toward the edge
// of the lava (vDepth) and with distance. Where it would hardly show, it is
// not drawn at all (nor written to the depth).
vec3 heatHaze() {
  vec2 suv = gl_FragCoord.xy / uScreenSize;
  float surfZ = vViewPosition.z;
  float behind = linearDepth(texture2D(tSceneDepth, suv).r) - surfZ;
  float k = clamp(vDepth, 0.0, 1.0) * (1.0 - smoothstep(24.0, 56.0, length(vViewPosition))) * smoothstep(0.4, 7.0, behind);
  if (k < 0.02) discard;
  vec2 w = vWorldPos.xz;
  float t = uTime;
  vec2 off = vec2(sin(w.y * 2.9 + t * 4.1 + sin(w.x * 1.7 + t * 1.3) * 1.5),
                  sin(w.x * 2.6 - t * 3.7 + sin(w.y * 2.1 - t * 1.1) * 1.5) + 0.6 * sin(w.x * 6.3 + w.y * 5.1 - t * 6.0));
  vec2 ruv = clamp(suv + off * k * 0.06 / max(surfZ, 1.0), 0.001, 0.999);
  if (linearDepth(texture2D(tSceneDepth, ruv).r) < surfZ) ruv = suv; // (not the pixels of something in front)
  vec3 c = texture2D(tSceneColor, ruv).rgb;
  if (any(isnan(c)) || any(isinf(c))) c = texture2D(tSceneColor, suv).rgb;
  return c;
}

#ifdef WATER_SSR
// Screen-space reflection: marches the reflected ray (view space) through
// the depth buffer, refines the first crossing, and returns the color there
// (rgb) with how far to trust it (a: fades at the screen edges and with
// ray length; 0 for a miss).
vec4 traceReflection(vec3 origin, vec3 dir) {
  float stepLen = 0.3;
  vec3 p = origin;
  for (int i = 0; i < 48; i++) {
    vec3 prev = p;
    p += dir * stepLen;
    stepLen *= 1.09;
    if (-p.z < uCamNear) break;
    vec2 uv = toScreen(p);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float sceneZ = linearDepth(texture2D(tSceneDepth, uv).r);
    float rayZ = -p.z;
    if (rayZ > sceneZ && rayZ - sceneZ < stepLen * 1.5 + 0.35) {
      vec3 a = prev;
      vec3 b = p;
      for (int k = 0; k < 5; k++) {
        vec3 m = (a + b) * 0.5;
        if (-m.z > linearDepth(texture2D(tSceneDepth, toScreen(m)).r)) b = m;
        else a = m;
      }
      vec2 huv = toScreen(b);
      vec2 edge = min(huv, 1.0 - huv);
      float trust = smoothstep(0.0, 0.1, min(edge.x, edge.y)) * (1.0 - smoothstep(24.0, 48.0, float(i)));
      return vec4(texture2D(tSceneColor, huv).rgb, trust);
    }
  }
  return vec4(0.0);
}
#endif
#endif

// How much of the sky the water mirrors, by its voxel sky light: dimmed
// where it is shaded from the sky, (Round 12) and none where the sky can't
// be seen (a lake in a cave mirrors no sky; it used to keep a fifth).
float skyReflection(float skyL) {
  return mix(0.2, 1.0, smoothstep(0.35, 0.9, skyL)) * smoothstep(0.0, 0.35, skyL);
}

// Surface normal from a sum of travelling waves (analytic derivatives)
// plus fine ripples from the water texture.
vec3 waterNormal(vec2 p, float t) {
  float s = 0.055 * uWaveStrength;
  vec2 g = vec2(0.0);
  g.x += cos(p.x * 0.8 + t * 1.3) * 0.8 * 0.5;
  g.y += cos(p.y * 0.65 - t * 1.05) * 0.65 * 0.5;
  float c3 = cos((p.x + p.y) * 1.7 + t * 2.2) * 1.7 * 0.22;
  g += vec2(c3);
  g *= s;
  // Small ripples in two directions.
  vec2 r = vec2(
    sin(p.x * 3.1 + p.y * 1.3 + t * 3.0) + sin(p.x * 5.3 - p.y * 2.9 - t * 4.1) * 0.5,
    sin(p.y * 3.4 - p.x * 1.1 + t * 2.6) + sin(p.y * 6.1 + p.x * 2.3 + t * 3.7) * 0.5);
  g += r * 0.02 * uWaveStrength;
  return normalize(vec3(-g.x, 1.0, -g.y));
}

void main() {
  if (vHaze > 0.5) {
    #ifdef WATER_SCREEN
      gl_FragColor = vec4(heatHaze(), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    #else
      discard; // (only over the finished image: High and Ultra)
    #endif
  }
  bool top = vNormal.y > 0.5;
  vec3 N = top ? waterNormal(vWorldPos.xz, uTime) : vNormal;
  vec3 V = normalize(cameraPosition - vWorldPos);
  // Seen from below exactly when the camera is under the drawn surface
  // (decided once per frame on the CPU with the same wave function), not
  // per fragment: near the waterline, wave crests rise above the eye, and a
  // per-fragment test drew them as bands of "underside" water.
  bool fromBelow = uUnderwater > 0.5;
  if (fromBelow) N = -N;
  float shadow = sunShadow();
  float skyL = vLight.x;
  float blkL = vLight.y;
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  vec3 lightAmt = worldLighting(vec3(0.0, 1.0, 0.0), skyL, blkL, 1.0, shadow);
  #if NUM_POINT_LIGHTS > 0
    lightAmt += pointLighting(vec3(0.0, 1.0, 0.0), -vViewPosition);
  #endif

  #ifdef WATER_SCREEN
  {
    // Physically based-ish water over the finished world image: what's
    // behind is bent by the waves, absorbed by the water on its way to the
    // eye (red first, so shallows are clear turquoise and depths blue), plus
    // the water's own scattered light; reflections come from the image
    // itself (Ultra) or the sky; foam where the water gets shallow.
    vec2 suv = gl_FragCoord.xy / uScreenSize;
    float surfZ = vViewPosition.z;
    vec3 color;
    if (fromBelow) {
      // From under water: the world above shows through Snell's window;
      // outside it the surface mirrors the water below (total internal reflection).
      vec3 above = texture2D(tSceneColor, clamp(suv + N.xz * 0.04, 0.001, 0.999)).rgb;
      vec3 mirror = uWaterFogColor * 2.0 * max(skyCurve(skyL), 0.15);
      color = mix(mirror, above * vec3(0.75, 0.9, 0.95), smoothstep(0.3, 0.55, ndv));
    } else {
      vec2 ruv = clamp(suv + clamp(N.xz * 0.35 / max(surfZ, 0.5), -0.05, 0.05), 0.001, 0.999);
      float floorZ = linearDepth(texture2D(tSceneDepth, ruv).r);
      if (floorZ < surfZ) {
        // Something in front of the water there: don't borrow its pixels.
        ruv = suv;
        floorZ = linearDepth(texture2D(tSceneDepth, suv).r);
      }
      vec3 behind = texture2D(tSceneColor, ruv).rgb;
      if (any(isnan(behind)) || any(isinf(behind))) behind = vec3(0.0);
      float pathLen = max(floorZ - surfZ, 0.0) * length(vViewPosition) / max(surfZ, 1e-3);
      vec3 T = exp(-vec3(0.46, 0.11, 0.07) * pathLen);
      vec3 scatter = vec3(0.012, 0.075, 0.13) * lightAmt;
      vec3 under = behind * T + scatter * (1.0 - T);

      vec3 R = reflect(-V, N);
      vec3 Rs = vec3(R.x, abs(R.y), R.z);
      vec3 refl = skyColor(Rs) * skyReflection(skyL);
      #ifdef WATER_SSR
        vec4 ssr = traceReflection(-vViewPosition, normalize((viewMatrix * vec4(R, 0.0)).xyz));
        refl = mix(refl, ssr.rgb, ssr.a);
      #endif
      float rs = max(dot(Rs, uLightDir), 0.0);
      refl += uLightColor * (pow(rs, 400.0) * 7.0 + pow(rs, 60.0) * 0.35) * shadow * smoothstep(0.5, 0.95, skyL);
      color = mix(under, refl, fresnel);
      if (top) {
        // Foam along shores and around anything standing in the water.
        float vdepth = pathLen * max(V.y, 0.05);
        float n = sin(vWorldPos.x * 3.7 + uTime * 1.7) * sin(vWorldPos.z * 3.1 - uTime * 1.3);
        float foam = (1.0 - smoothstep(0.0, 0.45, vdepth)) * (0.55 + 0.45 * n);
        color += vec3(0.85) * foam * 0.4 * lightAmt;
      }
    }
    color = applyFogLit(color, vWorldPos, skyL);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  #endif

  // What you see into the water: bluer and darker the deeper it is.
  float depth = max(vDepth, 0.05);
  float deepness = 1.0 - exp(-depth * 0.42);
  vec3 body = mix(vec3(0.07, 0.36, 0.40), vec3(0.015, 0.08, 0.2), deepness) * lightAmt;
  float tex = atlasTex(vec3(vWorldPos.xz * 0.25 + uTime * 0.02, uWaterLayer)).b;
  body *= 0.85 + tex * 0.3;
  float alpha = mix(0.5, 0.93, deepness);

  vec3 color;
  if (fromBelow) {
    // Looking up at the surface from under water: a bright, watery window.
    color = mix(uWaterFogColor * 2.0, skyColor(vec3(0.0, 1.0, 0.0)) * 0.6 * skyGate(skyL), 0.35) * max(skyCurve(skyL), 0.15);
    alpha = 0.8;
  } else {
    // Reflection of the sky (dimmed where the water is shaded from the sky)
    // plus a sharp glint of the sun.
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 refl = skyColor(R) * skyReflection(skyL);
    float rs = max(dot(R, uLightDir), 0.0);
    float spec = pow(rs, 400.0) * 7.0 + pow(rs, 60.0) * 0.35;
    refl += uLightColor * spec * shadow * smoothstep(0.5, 0.95, skyL);
    color = mix(body, refl, fresnel);
    alpha = mix(alpha, 1.0, fresnel);
    // Foam where the water meets the shore.
    if (top) {
      float n = sin(vWorldPos.x * 3.7 + uTime * 1.7) * sin(vWorldPos.z * 3.1 - uTime * 1.3);
      float foam = (1.0 - smoothstep(0.0, 0.55, vDepth)) * (0.55 + 0.45 * n);
      color += vec3(0.85) * foam * 0.4 * lightAmt;
      alpha = clamp(alpha + foam * 0.35, 0.0, 1.0);
    }
  }
  color = applyFogLit(color, vWorldPos, skyL);
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// Ground plants (see grass.js)
// ---------------------------------------------------------------------------
// Instanced pixel-art plants (grass tufts, ferns, reeds, cattails, flowers,
// lily pads) standing on blocks near the player: crossed cards textured from
// the block texture array, in exactly the style of the tall-grass block, lit
// like the terrain (voxel light at the block, sun shadows, light shining
// through the blades), swaying with the shared wind, and bending away from
// the player's feet. Lily pads lie flat and bob on the water's waves.

const grassVertex = /* glsl */ `
attribute float aTip;       // 0 at a plant's base, 1 at its top (sway)
attribute float aStep;      // texture layer offset (the upper card of a reed)
attribute float aFlat;      // 1: a flat card on the water (lily pad)
attribute vec3 iOffset;     // plant position (top of the block it stands on)
attribute vec4 iParams;     // angle, width scale, height scale, tint (0.5 = none)
attribute vec2 iLight;      // sky, block light above the block (0-1)
attribute float iLayer;     // texture layer
uniform vec3 uPlayer;       // the player's feet
uniform float uRadius;
uniform float uTime;
uniform float uWaveStrength;
varying vec3 vUvw;
varying float vTip;
varying vec2 vLight;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vTint;
#include <common>
${SHADOW_PARS_VERTEX}
${WIND_GLSL}
// Keep in sync with the water shader and js/water.js (surfaceHeight).
float plantWaveHeight(vec2 p, float t) {
  return (sin(p.x * 0.8 + t * 1.3) * 0.5 + sin(p.y * 0.65 - t * 1.05) * 0.5
        + sin((p.x + p.y) * 1.7 + t * 2.2) * 0.22) * 0.055 * uWaveStrength;
}
void main() {
  float c = cos(iParams.x);
  float s = sin(iParams.x);
  mat2 rot = mat2(c, s, -s, c);
  vec3 p = position;
  p.xz = rot * (p.xz * iParams.y);
  // Shrink away toward the edge of the field, so plants never pop in or out.
  float d = distance(iOffset.xz, uPlayer.xz);
  float fade = 1.0 - smoothstep(uRadius * 0.7, uRadius, d);
  p.y *= iParams.z;
  p *= mix(1.0, fade, 1.0 - aFlat * 0.5);
  vec3 wp = iOffset + p;
  if (aFlat > 0.5) {
    // Floating on the water surface.
    wp.y += plantWaveHeight(wp.xz, uTime) - 0.06 * uWaveStrength + 0.012;
  } else {
    // Wind: strongest at the tips (and more for taller plants).
    float tip = aTip * aTip;
    wp += windSway(wp, uTime) * 0.16 * tip * (0.5 + iParams.z * 0.5) * uWaveStrength;
    // Plants bend away from the player's feet.
    vec2 away = wp.xz - uPlayer.xz;
    float near = (1.0 - smoothstep(0.25, 1.0, length(away))) * (1.0 - smoothstep(0.4, 1.4, abs(iOffset.y - uPlayer.y)));
    wp.xz += normalize(away + vec2(1e-4)) * near * 0.35 * aTip;
    wp.y -= near * 0.15 * aTip;
  }
  vec4 worldPosition = vec4(wp, 1.0);
  // Soft, mostly-up normals: tufts read as a mass of blades, not flat cards.
  vec3 n = aFlat > 0.5 ? vec3(0.0, 1.0, 0.0) : normalize(vec3(rot * vec2(0.0, 0.35), 1.0).xzy);
  vec3 transformedNormal = (viewMatrix * vec4(n, 0.0)).xyz;
  #include <shadowmap_vertex>
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
  vUvw = vec3(uv, iLayer + aStep);
  vTip = aFlat > 0.5 ? 1.0 : aTip;
  vLight = iLight;
  vWorldPos = wp;
  vNormal = n;
  vTint = iParams.w;
}
`;

const grassFragment = /* glsl */ `
${ATLAS_GLSL}
varying vec3 vUvw;
varying float vTip;
varying vec2 vLight;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vTint;
${FRAGMENT_LIGHT_INCLUDES}
${WORLD_COMMON}
void main() {
  vec4 tex = atlasTex(vUvw);
  // Keep thin blades from dissolving at a distance (see the chunk shader).
  vec2 tdx = dFdx(vUvw.xy * 32.0);
  vec2 tdy = dFdy(vUvw.xy * 32.0);
  float lod = 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy)));
  tex.a *= 1.0 + max(lod, 0.0) * 0.3;
  if (tex.a < 0.5) discard;
  vec3 albedo = tex.rgb;
  // Meadow color variation, as on the grass blocks (0.5 = none).
  albedo *= 1.0 + (vTint - 0.502) * vec3(0.34, 0.16, -0.3);
  float shadow = sunShadow();
  // Blades are darker deep in the tuft, lit at the tips.
  vec3 light = worldLighting(vNormal, vLight.x, vLight.y, mix(0.55, 1.0, vTip), shadow);
  // Sunlight shining through the blades toward the eye.
  vec3 V = normalize(cameraPosition - vWorldPos);
  float through = pow(max(dot(-V, uLightDir), 0.0), 4.0) * sunVisibility(vLight.x, shadow);
  vec3 color = albedo * light + albedo * vec3(1.0, 1.05, 0.7) * uLightColor * through * 0.8 * vTip;
  color = applyFogLit(color, vWorldPos, vLight.x);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createGrassMaterial(atlas) {
  const uniforms = litUniforms({
    uPlayer: { value: new THREE.Vector3() },
    uRadius: { value: 16 },
  });
  const defines = {};
  bindPages(uniforms, defines, "uAtlas", atlas);
  return new THREE.ShaderMaterial({
    uniforms,
    defines,
    vertexShader: grassVertex,
    fragmentShader: grassFragment,
    lights: true,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------------------
// Distant terrain (level of detail, see lod-mesher.js)
// ---------------------------------------------------------------------------
// Flat-coloured blocky columns lit with the same model as the chunks (full
// sky light: they're the open surface, and beyond the shadow maps' reach).
// Water gets the near water's body colour, depth, fresnel sky reflection and
// sun glint, without waves (too far away to see them).

const lodVertex = /* glsl */ `
attribute vec4 aColor; // sRGB colour, ambient occlusion
attribute vec4 aInfo;  // normal index, kind, water depth
varying vec3 vColor;
varying float vAo;
varying vec3 vWorldPos;
flat varying vec3 vNormal;
flat varying float vKind;
varying float vDepth;

const vec3 FACE_NORMALS[6] = vec3[6](
  vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0),
  vec3(0.0, -1.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 0.0, -1.0));

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
  vWorldPos = worldPosition.xyz;
  vColor = pow(aColor.rgb, vec3(2.2));
  vAo = aColor.a;
  vNormal = FACE_NORMALS[int(aInfo.x + 0.5)];
  vKind = aInfo.y;
  vDepth = aInfo.z;
}
`;

const lodFragment = /* glsl */ `
varying vec3 vColor;
varying float vAo;
varying vec3 vWorldPos;
flat varying vec3 vNormal;
flat varying float vKind;
varying float vDepth;
${WORLD_COMMON}

void main() {
  vec3 N = vNormal;
  int kind = int(vKind + 0.5);
  vec3 color = vColor * worldLighting(N, 1.0, 0.0, vAo, 1.0);
  if (kind == 1) {
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 lightAmt = worldLighting(up, 1.0, 0.0, 1.0, 1.0);
    float deepness = 1.0 - exp(-max(vDepth, 0.05) * 0.42);
    vec3 body = mix(vec3(0.07, 0.36, 0.40), vec3(0.015, 0.08, 0.2), deepness) * lightAmt;
    // The sandy floor showing through shallow water.
    vec3 floorCol = vColor * lightAmt * 0.55 * exp(-vDepth * vec3(0.5, 0.22, 0.16));
    vec3 base = mix(floorCol, body, mix(0.5, 0.93, deepness));
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 refl = skyColor(R);
    // A broad glint: at this distance the waves blur the sun's reflection.
    float rs = max(dot(R, uLightDir), 0.0);
    refl += uLightColor * (pow(rs, 150.0) * 2.5 + pow(rs, 24.0) * 0.25);
    color = mix(base, refl, fresnel);
  }
  color = applyFog(color, vWorldPos);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createLodMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...worldUniforms },
    vertexShader: lodVertex,
    fragmentShader: lodFragment,
  });
}

// ---------------------------------------------------------------------------
// Sky dome
// ---------------------------------------------------------------------------

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  gl_Position = (projectionMatrix * viewMatrix * wp).xyww; // on the far plane, behind everything
}
`;

const skyFragment = /* glsl */ `
varying vec3 vDir;
uniform float uCloudCoverage;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform float uCloudHeight;
uniform float uStarAngle;
uniform float uWriteSkyMask; // 1: alpha = sky mask (post-processing), 0: opaque alpha (drawing to the screen)
${WORLD_COMMON}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float cloudFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < CLOUD_OCTAVES; i++) {
    s += vnoise(p) * a;
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s / (1.0 - pow(0.5, float(CLOUD_OCTAVES)));
}

float stars(vec3 dir) {
  // Stars turn with the sky.
  float c = cos(uStarAngle);
  float s = sin(uStarAngle);
  vec3 d = vec3(c * dir.x - s * dir.y, s * dir.x + c * dir.y, dir.z);
  vec3 p = d * 170.0;
  vec3 cell = floor(p);
  float h = hash13(cell);
  if (h < 0.991) return 0.0;
  vec3 offs = vec3(hash13(cell + 1.7), hash13(cell + 5.3), hash13(cell + 9.1)) - 0.5;
  float dist = length(fract(p) - 0.5 - offs * 0.5);
  float brightness = (h - 0.991) / 0.009;
  float twinkle = 0.75 + 0.25 * sin(uTime * (1.5 + h * 4.0) + h * 91.0);
  return smoothstep(0.22, 0.0, dist) * (0.4 + brightness * 1.6) * twinkle;
}

void main() {
  vec3 dir = normalize(vDir);
  if (uUnderwater > 0.5) {
    // Seen from under water, the sky is just a brighter patch of murk above
    // (opaque in both mask modes).
    gl_FragColor = vec4(uWaterFogColor * (1.0 + 2.5 * smoothstep(-0.1, 0.9, dir.y)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  vec3 col = skyColor(dir);
  float horizonFade = smoothstep(-0.02, 0.03, dir.y);

  // Moon: a cratered disc with a soft halo.
  float mm = dot(dir, uMoonDir);
  float moonUp = smoothstep(-0.05, 0.05, uMoonDir.y);
  float moonDisc = smoothstep(0.99935, 0.9996, mm);
  vec3 md = dir - uMoonDir * mm;
  vec3 moonCol = vec3(0.0);
  if (moonDisc > 0.0) { // (craters only matter inside the disc)
    float crater = vnoise(md.xy * 900.0 + md.z * 300.0) * 0.5 + vnoise(md.yz * 2200.0) * 0.5;
    moonCol = vec3(1.0, 1.02, 1.08) * (0.55 + 0.45 * crater) * 2.2;
  }

  // Stars fade in as the sky darkens.
  float starAmt = uNight * horizonFade * (1.0 - moonDisc);
  if (starAmt > 0.0) col += vec3(0.9, 0.95, 1.1) * stars(dir) * starAmt;

  col = mix(col, moonCol, moonDisc * moonUp * horizonFade);
  col += vec3(0.08, 0.1, 0.16) * pow(max(mm, 0.0), 400.0) * moonUp * 2.0;

  // Sun disc (very bright: bloom turns it into a glowing ball).
  float mu = dot(dir, uSunDir);
  float sunDisc = smoothstep(0.99955, 0.99972, mu);
  col += uSunGlowColor * sunDisc * 45.0 * horizonFade * smoothstep(-0.1, 0.02, uSunDir.y);

  // Clouds: a layer of soft fbm clouds at uCloudHeight, lit from the sun side.
  float cloudA = 0.0;
  #if CLOUD_OCTAVES > 0
  // Drawn only from below the layer: near it every direction samples the same
  // spot, and above it the plane would be traced behind the viewer.
  float below = 1.0 - smoothstep(uCloudHeight - 20.0, uCloudHeight - 2.0, cameraPosition.y);
  if (dir.y > 0.005 && below > 0.0) {
    float t = (uCloudHeight - cameraPosition.y) / dir.y;
    vec2 p = cameraPosition.xz + dir.xz * t;
    vec2 q = p * 0.0028 + vec2(uTime * 0.006, uTime * 0.0021);
    float n = cloudFbm(q);
    float cover = smoothstep(1.0 - uCloudCoverage, 1.0 - uCloudCoverage + 0.28, n);
    float n2 = cloudFbm(q + normalize(uSunDir.xz + 1e-4) * 0.035);
    float lit = clamp(0.55 + (n - n2) * 4.0, 0.0, 1.0);
    vec3 cloudCol = mix(uCloudShade, uCloudLit, lit);
    // Silver lining near the sun.
    cloudCol += uSunGlowColor * pow(max(mu, 0.0), 12.0) * 0.6 * (1.0 - cover);
    float fade = smoothstep(0.005, 0.25, dir.y);
    cloudA = cover * fade * 0.94 * below;
    col = mix(col, cloudCol, cloudA);
  }
  #endif

  // Alpha marks sky visibility for the light-shaft pass (0 = open sky). When
  // drawing straight to the canvas it must stay opaque: three.js creates the
  // WebGL context with an alpha channel, so alpha 0 would make the page show
  // through.
  gl_FragColor = vec4(col, mix(1.0, cloudA, uWriteSkyMask));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// Material factories
// ---------------------------------------------------------------------------

function litUniforms(extra) {
  return { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...worldUniforms, ...extra };
}

// (Round 12) The terrain's textures (the pages of the atlas and the relief,
// the flipbooks) as uniforms and defines.
function terrainTextures(atlas, relief, { reliefToo = true, flipbooks = true } = {}) {
  const uniforms = {};
  const defines = {};
  bindPages(uniforms, defines, "uAtlas", atlas);
  if (reliefToo) bindPages(uniforms, defines, "uRelief", relief);
  if (flipbooks) bindFlipbooks(uniforms, defines, atlas);
  return { uniforms, defines };
}

export function createChunkMaterials(atlas, waterLayer, relief) {
  const ot = terrainTextures(atlas, relief);
  const opaque = new THREE.ShaderMaterial({
    uniforms: litUniforms({ ...ot.uniforms, uEmissiveBoost: { value: 4.0 } }),
    vertexShader: chunkVertex,
    fragmentShader: chunkFragment,
    lights: true,
    defines: ot.defines,
  });
  const ct = terrainTextures(atlas, relief);
  const cutout = new THREE.ShaderMaterial({
    uniforms: litUniforms({ ...ct.uniforms, uEmissiveBoost: { value: 4.0 } }),
    vertexShader: chunkVertex,
    fragmentShader: chunkFragment,
    lights: true,
    side: THREE.DoubleSide,
    defines: { ...ct.defines, CUTOUT: "" },
  });
  const wt = terrainTextures(atlas, relief, { reliefToo: false, flipbooks: false });
  const water = new THREE.ShaderMaterial({
    uniforms: litUniforms({
      ...wt.uniforms,
      uWaterLayer: { value: waterLayer },
      tSceneColor: { value: null },
      tSceneDepth: { value: null },
      uScreenSize: { value: new THREE.Vector2(1, 1) },
      uCamNear: { value: 0.1 },
      uCamFar: { value: 1000 },
      uProjection: { value: new THREE.Matrix4() },
    }),
    vertexShader: waterVertex,
    fragmentShader: waterFragment,
    lights: true,
    defines: wt.defines,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const dt = terrainTextures(atlas, relief, { reliefToo: false });
  const cutoutDepth = new THREE.ShaderMaterial({
    uniforms: { ...dt.uniforms, uTime: worldUniforms.uTime, uWaveStrength: worldUniforms.uWaveStrength, uWind: worldUniforms.uWind },
    vertexShader: cutoutDepthVertex,
    fragmentShader: cutoutDepthFragment,
    defines: dt.defines,
    side: THREE.DoubleSide,
  });
  // (Round 14) Lava: the opaque terrain's shader with only lava's look in it
  // (a chunk's lava faces are their own group of its opaque mesh, see
  // chunk.js), so the rest of the terrain doesn't pay for lava's code.
  const lt = terrainTextures(atlas, relief);
  const lava = new THREE.ShaderMaterial({
    uniforms: litUniforms({ ...lt.uniforms, uEmissiveBoost: opaque.uniforms.uEmissiveBoost }),
    vertexShader: chunkVertex,
    fragmentShader: chunkFragment,
    lights: true,
    defines: { ...lt.defines, LAVA: "" },
  });
  // Emissive blocks share the materials above; `uEmissiveBoost` is kept in
  // sync across both terrain materials by sky/graphics code.
  return { opaque, cutout, water, cutoutDepth, lava };
}

export function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...worldUniforms,
      uCloudCoverage: { value: 0.4 },
      uCloudLit: { value: new THREE.Color(1, 1, 1) },
      uCloudShade: { value: new THREE.Color(0.6, 0.65, 0.75) },
      uCloudHeight: { value: 150 },
      uStarAngle: { value: 0 },
      uWriteSkyMask: { value: 1 },
    },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true, // drawn last among opaque objects (see Sky): covered pixels fail early
    depthFunc: THREE.LessEqualDepth,
    defines: { CLOUD_OCTAVES: 4 },
  });
}

// ---------------------------------------------------------------------------
// Entities (dropped items, the held item, mobs)
// ---------------------------------------------------------------------------
// Lit with the same model as terrain. There is no per-vertex voxel light, so
// each object supplies the light level at its position through uniforms,
// set per draw in onBeforeRender (see bindEntityLight below).

const entityVertex = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewPosition;
varying vec2 vUv;
#ifdef USE_ARRAY_TEX
  attribute float aLayer;
  varying float vLayer;
#endif
#if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
  varying vec3 vColor;
#endif
#ifdef USE_SPEC
  varying vec3 vLocal;
#endif
#include <common>
${SHADOW_PARS_VERTEX}
void main() {
  vec4 localPos = vec4(position, 1.0);
  #ifdef USE_SPEC
    vLocal = position;
  #endif
  vec3 objectNormal = normal;
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    objectNormal = mat3(instanceMatrix) * objectNormal;
  #endif
  vec4 worldPosition = modelMatrix * localPos;
  // (Round 24) Placed through modelViewMatrix (made on the CPU in double
  // precision), not viewMatrix * worldPosition: thousands of blocks out (a
  // canyon run) the world position's single precision left millimetres of
  // jitter, which an aircraft's own cockpit, a hand's breadth from the eye,
  // showed as a shimmer and the hull fighting the cab.
  vec4 mvPosition = modelViewMatrix * localPos;
  gl_Position = projectionMatrix * mvPosition;
  vec3 transformedNormal = normalMatrix * objectNormal;
  #include <shadowmap_vertex>
  vWorldPos = worldPosition.xyz;
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vViewPosition = -mvPosition.xyz;
  vUv = uv;
  #ifdef USE_ARRAY_TEX
    vLayer = aLayer;
  #endif
  #if defined(USE_INSTANCING_COLOR)
    vColor = instanceColor;
  #elif defined(USE_COLOR)
    vColor = color;
  #endif
}
`;

const entityFragment = /* glsl */ `
uniform vec2 uLight;   // sky, block light at the object (0-1)
uniform vec3 uFlash;   // additive tint (hit flash)
uniform float uGlow;   // 0-1: how much bright texels glow (mob eyes)
uniform float uOpacity;
uniform float uFill;   // extra ambient (the held item stays readable when backlit)
#ifdef USE_ARRAY_TEX
  ${ATLAS_GLSL}
  varying float vLayer;
#endif
#ifdef USE_MAP
  uniform sampler2D uMap;
#endif
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewPosition;
varying vec2 vUv;
#if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
  varying vec3 vColor;
#endif
${FRAGMENT_LIGHT_INCLUDES}
${WORLD_COMMON}
${POINT_LIGHTS}
#ifdef USE_SPEC
  // A surface finish (UFO hulls, the jet): specular light from the sun or
  // moon, a sky/ground reflection that grows at grazing angles, a fine
  // grain or lathe-turned "brushed" marks in object space.
  uniform vec4 uSurf;   // specular strength, gloss exponent, reflection, grain
  uniform float uBrush; // brushed-metal streaks (0-1)
  uniform vec4 uPanel;  // panel lines: strength, panels per unit; livery: two-tone strength, scale
  #ifdef USE_SKIN
    // An aircraft skin (the jets): per-panel tone variation (coating
    // patches), exhaust soot toward the nozzles, faint grime streaks along
    // the airflow; x tone, y soot, z where the soot starts (model z), w streaks.
    uniform vec4 uSkin;
  #endif
  varying vec3 vLocal;
  float srfHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float srfNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(srfHash(i), srfHash(i + vec3(1, 0, 0)), f.x), mix(srfHash(i + vec3(0, 1, 0)), srfHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(srfHash(i + vec3(0, 0, 1)), srfHash(i + vec3(1, 0, 1)), f.x), mix(srfHash(i + vec3(0, 1, 1)), srfHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
#endif
void main() {
  vec4 albedo = vec4(1.0);
  #ifdef USE_ARRAY_TEX
    albedo = atlasTex(vec3(vUv, vLayer));
  #endif
  #ifdef USE_MAP
    albedo = texture2D(uMap, vUv);
  #endif
  #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
    albedo.rgb *= vColor;
  #endif
  if (albedo.a < 0.5) discard;
  vec3 N = normalize(vNormalW);
  if (!gl_FrontFacing) N = -N;
  float shadow = sunShadow();
  vec3 light = worldLighting(N, uLight.x, uLight.y, 1.0, shadow);
  light += (uAmbientSky * skyCurve(uLight.x) + uTorchColor * torchCurve(uLight.y)) * uFill;
  #if NUM_POINT_LIGHTS > 0
    light += pointLighting(N, -vViewPosition);
  #endif
  #ifdef USE_SPEC
    float grain = 0.0;
    if (uSurf.w > 0.0) {
      grain = (srfNoise(vLocal * 34.0) - 0.5) * 0.65 + (srfNoise(vLocal * 150.0) - 0.5) * 0.35;
      albedo.rgb *= 1.0 + grain * uSurf.w;
    }
    float brush = 0.0;
    if (uBrush > 0.0) brush = (srfNoise(vec3(length(vLocal.xz) * 520.0, vLocal.y * 3.0, 0.5)) - 0.5) * uBrush;
    if (uPanel.z > 0.0) {
      // A two-tone livery: large soft-edged patches of a lighter shade.
      float n = srfNoise(vLocal * uPanel.w) * 0.65 + srfNoise(vLocal * uPanel.w * 2.3 + 7.1) * 0.35;
      albedo.rgb *= 1.0 + uPanel.z * smoothstep(0.52, 0.58, n);
    }
    if (uPanel.x > 0.0) {
      // Panel lines: a staggered grid of thin seams (anti-aliased by the
      // screen footprint, so they don't shimmer far away).
      vec3 q = vLocal * uPanel.y;
      float row = floor(q.z);
      float dx = 0.5 - abs(fract(q.x + row * 0.37) - 0.5);
      float dz = 0.5 - abs(fract(q.z) - 0.5);
      float dy = 0.5 - abs(fract(q.y * 1.3 + row * 0.21) - 0.5);
      float wx = fwidth(q.x) + 0.012;
      float wz = fwidth(q.z) + 0.012;
      float wy = fwidth(q.y * 1.3) + 0.012;
      float line = max(max(1.0 - smoothstep(0.0, wx, dx), 1.0 - smoothstep(0.0, wz, dz)), 1.0 - smoothstep(0.0, wy, dy) * 1.0);
      // Far away the seams fade into the paint.
      float fade = clamp(1.0 - max(wx, wz) * 6.0, 0.0, 1.0);
      albedo.rgb *= 1.0 - uPanel.x * line * fade;
      #ifdef USE_SKIN
        // Each panel a slightly different shade (replaced coating patches).
        vec3 cell = vec3(floor(q.x + row * 0.37), row, floor(q.y * 1.3 + row * 0.21));
        albedo.rgb *= 1.0 + (srfHash(cell + 3.7) - 0.5) * uSkin.x * (0.4 + 0.6 * fade);
      #endif
    }
    #ifdef USE_SKIN
      // Exhaust soot around the tail, heaviest near the nozzles.
      float soot = smoothstep(uSkin.z, uSkin.z + 2.2, vLocal.z) * (1.0 - smoothstep(1.2, 2.6, abs(vLocal.x)));
      soot *= 0.75 + 0.5 * srfNoise(vLocal * vec3(3.0, 3.0, 1.2));
      albedo.rgb *= 1.0 - uSkin.y * soot;
      // Grime streaks running back along the airflow.
      float streak = srfNoise(vec3(vLocal.x * 7.0, vLocal.y * 7.0, vLocal.z * 0.35));
      albedo.rgb *= 1.0 - uSkin.w * smoothstep(0.55, 0.8, streak);
    #endif
  #endif
  vec3 color = albedo.rgb * light + uFlash;
  #ifdef USE_SPEC
  {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 H = normalize(uLightDir + V);
    float nl = max(dot(N, uLightDir), 0.0);
    float gloss = max(2.0, uSurf.y * (1.0 + brush * 1.2 + grain * uSurf.w * 0.6));
    float spec = pow(max(dot(N, H), 0.0), gloss) * (gloss + 8.0) / 25.13 * nl;
    float vis = sunVisibility(uLight.x, shadow);
    vec3 tint = mix(vec3(1.0), albedo.rgb / max(0.05, max(albedo.r, max(albedo.g, albedo.b))), 0.3);
    color += uLightColor * spec * uSurf.x * vis * (1.0 + brush * 2.0) * tint;
    vec3 R = reflect(-V, N);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 env = mix(uAmbientGround, uAmbientSky * 1.3, smoothstep(-0.25, 0.35, R.y)) * skyCurve(clamp(uLight.x, 0.0, 1.0));
    color += env * uSurf.z * (0.06 + 0.94 * fres) * tint;
  }
  #endif
  if (uGlow > 0.0) {
    float lum = max(albedo.r, max(albedo.g, albedo.b));
    // (Round 9: a matte texel, alpha just below 1, never glows: see mob-models.js MATTE.)
    color = mix(color, albedo.rgb * 5.0, uGlow * smoothstep(0.55, 0.9, lum) * step(0.985, albedo.a));
  }
  color = applyFogLit(color, vWorldPos, uLight.x);
  gl_FragColor = vec4(color, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// kind: "array" (block faces from the texture array; needs an aLayer attribute),
// "color" (vertex colors), or "map" (a regular 2D texture).
// finish: { spec, gloss, env, grain, brush } for a surface finish (see
// USE_SPEC in the shader), or null.
export function createEntityMaterial(kind, texture = null, { transparent = false, side = THREE.FrontSide, finish = null } = {}) {
  const defines = {};
  const uniforms = litUniforms({
    uLight: { value: new THREE.Vector2(1, 0) },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uGlow: { value: 0 },
    uOpacity: { value: 1 },
    uFill: { value: 0 },
  });
  if (kind === "array") {
    defines.USE_ARRAY_TEX = "";
    bindPages(uniforms, defines, "uAtlas", texture);
  } else if (kind === "map") {
    defines.USE_MAP = "";
    uniforms.uMap = { value: texture };
  }
  if (finish) {
    defines.USE_SPEC = "";
    uniforms.uSurf = { value: new THREE.Vector4(finish.spec ?? 0.5, finish.gloss ?? 40, finish.env ?? 0.3, finish.grain ?? 0) };
    uniforms.uBrush = { value: finish.brush ?? 0 };
    uniforms.uPanel = { value: new THREE.Vector4(finish.panel ?? 0, finish.panelScale ?? 1, finish.livery ?? 0, finish.liveryScale ?? 0.3) };
    if (finish.skin) {
      defines.USE_SKIN = "";
      uniforms.uSkin = { value: new THREE.Vector4(finish.skin.tone ?? 0, finish.skin.soot ?? 0, finish.skin.sootZ ?? 5, finish.skin.streaks ?? 0) };
    }
  }
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: entityVertex,
    fragmentShader: entityFragment,
    lights: true,
    defines,
    vertexColors: kind === "color",
    transparent,
    side,
  });
}

// Makes `mesh` (and any child meshes) upload its own light level and flash
// color right before it's drawn. getState() returns { sky, block, flash?, glow? }.
export function bindEntityLight(object, getState) {
  object.traverse((m) => {
    if (!m.isMesh) return;
    m.onBeforeRender = (renderer, scene, camera, geometry, material) => {
      if (!material.uniforms || !material.uniforms.uLight) return;
      const s = getState();
      material.uniforms.uLight.value.set(s.sky / 15, s.block / 15);
      if (s.flash) material.uniforms.uFlash.value.copy(s.flash);
      else material.uniforms.uFlash.value.setRGB(0, 0, 0);
      material.uniforms.uGlow.value = s.glow ?? 0;
      material.uniformsNeedUpdate = true;
    };
  });
}
