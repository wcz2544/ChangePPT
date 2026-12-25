export const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const BLIT_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(uTex, vUv);
  }
`;

export const BLIT_SSAO_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform sampler2D uDepthTex;
  uniform vec2 uTexelSize;
  uniform float uNear;
  uniform float uFar;
  uniform float uAoStrength;
  varying vec2 vUv;

  float linearizeDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
  }

  float hashPixel(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec4 src = texture2D(uTex, vUv);
    if (uAoStrength <= 0.004) {
      gl_FragColor = src;
      return;
    }

    float d0 = texture2D(uDepthTex, vUv).r;
    // Skip sky dome / far background so skies stay 100% crisp and untouched
    if (d0 >= 0.9994) {
      gl_FragColor = src;
      return;
    }

    float z0 = linearizeDepth(d0);
    // Depth-adaptive bilateral contact range prevents silhouette dark halos against distant walls
    float maxRange = clamp(z0 * 0.13, 0.24, 2.4);
    float bias = clamp(z0 * 0.009, 0.015, 0.16);
    float rot = hashPixel(floor(gl_FragCoord.xy)) * 6.2831853;
    float cs = cos(rot);
    float sn = sin(rot);
    mat2 rotM = mat2(cs, -sn, sn, cs);

    // 8 golden-angle dual-ring contact offsets (tight 4.5px crease + 13px soft architectural cavity)
    vec2 taps[8];
    taps[0] = vec2( 1.0,  0.0) * 4.5;
    taps[1] = vec2(-0.5,  0.866) * 4.5;
    taps[2] = vec2(-0.5, -0.866) * 4.5;
    taps[3] = vec2( 0.0,  1.0) * 8.5;
    taps[4] = vec2( 0.866, -0.5) * 12.5;
    taps[5] = vec2(-0.866, -0.5) * 12.5;
    taps[6] = vec2( 0.5,  0.866) * 13.5;
    taps[7] = vec2(-1.0,  0.0) * 11.5;

    float occ = 0.0;
    for (int i = 0; i < 8; i++) {
      vec2 ofs = (rotM * taps[i]) * uTexelSize;
      vec2 suv = clamp(vUv + ofs, vec2(0.001), vec2(0.999));
      float ds = texture2D(uDepthTex, suv).r;
      if (ds < 0.9995) {
        float zs = linearizeDepth(ds);
        float dz = z0 - zs;
        // Bilateral occlusion: neighbor must be closer than current pixel AND physically nearby
        float close = smoothstep(bias, bias * 4.5, dz);
        float range = 1.0 - smoothstep(maxRange * 0.35, maxRange, dz);
        occ += close * range;
      }
    }

    occ = clamp(occ / 8.0, 0.0, 1.0);
    // Fade AO smoothly out at extreme distances so aerial fog stays clean
    float distFade = 1.0 - smoothstep(32.0, 72.0, z0);
    float ao = 1.0 - occ * uAoStrength * distFade;
    gl_FragColor = vec4(src.rgb * clamp(ao, 0.42, 1.0), src.a);
  }
`;

export const BLOOM_EXTRACT_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;

  void main() {
    vec3 col = max(texture2D(uTex, vUv).rgb, vec3(0.0));
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float soft = clamp(luma - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = (soft * soft) / max(4.0 * uKnee, 1e-4);
    float contrib = max(soft, luma - uThreshold) / max(luma, 1e-4);
    gl_FragColor = vec4(col * max(contrib, 0.0), 1.0);
  }
`;

export const KAWASE_BLUR_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec2 uTexelSize;
  uniform float uOffset;
  varying vec2 vUv;

  void main() {
    vec2 halfPixel = uTexelSize * uOffset;
    vec3 sum = texture2D(uTex, vUv).rgb * 4.0;
    sum += texture2D(uTex, vUv - halfPixel).rgb;
    sum += texture2D(uTex, vUv + halfPixel).rgb;
    sum += texture2D(uTex, vUv + vec2(halfPixel.x, -halfPixel.y)).rgb;
    sum += texture2D(uTex, vUv + vec2(-halfPixel.x, halfPixel.y)).rgb;
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }
`;

export const BLOOM_UPSAMPLE_FRAG = /* glsl */ `
  uniform sampler2D uLowTex;
  uniform sampler2D uHighTex;
  uniform vec2 uTexelSize;
  uniform float uScatter;
  varying vec2 vUv;

  void main() {
    // 9-tap tent filter upsample for silky multi-scale optical bloom (zero muddy glow blobs)
    vec2 t = uTexelSize * 1.15;
    vec3 low = texture2D(uLowTex, vUv).rgb * 4.0;
    low += (
      texture2D(uLowTex, vUv + vec2( t.x, 0.0)).rgb +
      texture2D(uLowTex, vUv + vec2(-t.x, 0.0)).rgb +
      texture2D(uLowTex, vUv + vec2(0.0,  t.y)).rgb +
      texture2D(uLowTex, vUv + vec2(0.0, -t.y)).rgb
    ) * 2.0;
    low += (
      texture2D(uLowTex, vUv + vec2( t.x,  t.y)).rgb +
      texture2D(uLowTex, vUv + vec2(-t.x,  t.y)).rgb +
      texture2D(uLowTex, vUv + vec2( t.x, -t.y)).rgb +
      texture2D(uLowTex, vUv + vec2(-t.x, -t.y)).rgb
    );
    low /= 16.0;

    vec3 high = texture2D(uHighTex, vUv).rgb;
    gl_FragColor = vec4(mix(high, low, uScatter) + low * 0.32, 1.0);
  }
`;

export const CINEMA_POSTFX_FRAG = /* glsl */ `
  uniform sampler2D uSceneTex;
  uniform sampler2D uBloomTex;
  uniform sampler2D uHalationTex;
  uniform vec2 uResolution;
  uniform float uBloomStrength;
  uniform float uHalationStrength;
  uniform float uCaStrength;
  uniform float uGrainStrength;
  uniform float uFrameSeed;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uLift;
  uniform vec3 uGain;
  uniform float uVignette;
  uniform float uFadeToBlack;
  uniform float uToneMap;
  varying vec2 vUv;

  // ACES Filmic Tone Mapping (Narkowicz 2015 fit)
  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  // AgX Filmic Tone Mapping (Troy Sobotka / Blender 4.0 inset-outset fit)
  // Desaturates intense highlights gracefully toward warm/cool filmic cream (kills neon plastic clipping!)
  vec3 agxContrastApprox(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return + 15.5     * x4 * x2
           - 40.14    * x4 * x
           + 31.96    * x4
           - 6.868    * x2 * x
           + 0.4298   * x2
           + 0.1191   * x
           - 0.00232;
  }

  vec3 agxToneMap(vec3 val) {
    const mat3 agxMat = mat3(
      0.842479062253094, 0.0423282422610123, 0.0423756549057051,
      0.0784335999999992, 0.878468636469772, 0.0784336,
      0.0792237451477643, 0.0791661274605434, 0.879142973793104
    );
    const mat3 agxMatInv = mat3(
       1.19687900512017,  -0.0528968517574562, -0.0529716355144438,
      -0.0980208811401368, 1.15190312990417,   -0.0980434501171241,
      -0.0990297440797205,-0.0989611768448433,  1.15107367264116
    );
    const float minEv = -12.47393;
    const float maxEv = 4.026069;

    vec3 v = max(val, vec3(1e-6));
    v = agxMat * v;
    v = clamp(log2(max(v, vec3(1e-6))), minEv, maxEv);
    v = (v - minEv) / (maxEv - minEv);
    v = agxContrastApprox(v);
    v = agxMatInv * v;
    // Slight punchy filmic look (gentle midtone clarity without over-saturating)
    float luma = dot(v, vec3(0.2126, 0.7152, 0.0722));
    v = clamp(mix(vec3(luma), v, 1.08), 0.0, 1.0);
    // Decode AgX display gamma back to linear so downstream linearToSrgb remains exact
    return pow(v, vec3(2.2));
  }

  // Deterministic virtual-frame hash grain (zero wall-clock jitter)
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float distSq = dot(centered, centered);

    // Subtle radial chromatic aberration
    vec2 caOffset = centered * distSq * uCaStrength * 4.0;
    vec3 col;
    if (uCaStrength > 0.00001) {
      col.r = texture2D(uSceneTex, vUv + caOffset).r;
      col.g = texture2D(uSceneTex, vUv).g;
      col.b = texture2D(uSceneTex, vUv - caOffset).b;
    } else {
      col = texture2D(uSceneTex, vUv).rgb;
    }

    // Bloom addition
    vec3 bloom = texture2D(uBloomTex, vUv).rgb * uBloomStrength;
    col += bloom;

    // Warm film halation (red-orange tint around high-energy highlights)
    vec3 halRaw = texture2D(uHalationTex, vUv).rgb;
    float halLuma = dot(halRaw, vec3(0.299, 0.587, 0.114));
    vec3 halTint = vec3(1.0, 0.34, 0.12) * max(halLuma - 0.02, 0.0) * uHalationStrength;
    col += halTint;

    // Lift / Gain grading in linear space before tone mapping
    col = max(col * uGain + uLift, vec3(0.0));

    // Exposure & Filmic tone mapping (AgX default for natural highlight rolloff; ACES optional)
    col *= uExposure;
    if (uToneMap > 0.5) {
      col = acesFilm(max(col, vec3(0.0)));
    } else {
      col = agxToneMap(max(col, vec3(0.0)));
    }

    // Contrast around perceptual midpoint (in tone-mapped linear-ish space)
    if (abs(uContrast - 1.0) > 0.001) {
      col = clamp((col - 0.18) * uContrast + 0.18, 0.0, 1.0);
    }

    // Saturation grade
    if (abs(uSaturation - 1.0) > 0.001) {
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = clamp(mix(vec3(lum), col, uSaturation), 0.0, 1.0);
    }

    // Optical vignette
    float vig = 1.0 - smoothstep(0.28, 0.92, distSq * 1.45) * uVignette;
    col *= vig;

    // Fade-to-black / presenter blackout
    col *= clamp(1.0 - uFadeToBlack, 0.0, 1.0);

    // Single linear -> sRGB encode at very end of pipeline
    col = linearToSrgb(clamp(col, 0.0, 1.0));

    // Deterministic virtual-frame fine 35mm film grain applied in perceptual sRGB space
    // (prevents 12.92x shadow amplification when encoding linear->sRGB!)
    if (uGrainStrength > 0.0001) {
      float n = hash12(vUv * uResolution + vec2(uFrameSeed * 17.31, uFrameSeed * 43.17)) - 0.5;
      float shadowWeight = 0.28 + 0.72 * (1.0 - dot(col, vec3(0.333)));
      col = clamp(col + n * uGrainStrength * shadowWeight * (1.0 - uFadeToBlack), 0.0, 1.0);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const GPU_TEXT_INSTANCED_VERT = /* glsl */ `
  attribute vec4 aInstanceTransform; // x, y (design px center), width, height
  attribute vec4 aInstanceUV;        // u0, v0, u1, v1 (atlas UVs, bottom-up corrected in shader)
  attribute vec4 aInstanceColor;     // linear r, g, b, opacity
  attribute vec4 aInstanceEffects;   // rotation (rad), blurX (design px), blurY (design px), glow
  attribute vec4 aInstanceClip;      // clip x0, y0, x1, y1 in design px

  uniform vec2 uDesignSize;

  varying vec2 vUv;
  varying vec2 vAtlasUv0;
  varying vec2 vAtlasUv1;
  varying vec2 vDesignPos;
  varying vec4 vColor;
  varying vec2 vBlurUv;
  varying float vGlow;
  varying vec4 vClip;

  void main() {
    vec2 local = position.xy; // [-0.5 .. 0.5], where +0.5 is top edge (uv.y = 1.0)
    vec2 size = aInstanceTransform.zw;
    // Flip local.y into top-down design space so uv.y=1 (top of Canvas2D glyph) sits at top of quad
    // and double-negation with ndc.y preserves upright CCW front-facing orientation!
    vec2 scaled = vec2(local.x * size.x, -local.y * size.y);

    float rot = aInstanceEffects.x;
    float cs = cos(rot);
    float sn = sin(rot);
    vec2 rotated = vec2(
      scaled.x * cs - scaled.y * sn,
      scaled.x * sn + scaled.y * cs
    );

    vec2 designPos = aInstanceTransform.xy + rotated;
    // Design coords: (0,0) top-left -> (1920,1080) bottom-right
    // NDC: (-1,1) top-left -> (1,-1) bottom-right
    vec2 ndc = vec2(
      (designPos.x / uDesignSize.x) * 2.0 - 1.0,
      1.0 - (designPos.y / uDesignSize.y) * 2.0
    );

    gl_Position = vec4(ndc, 0.0, 1.0);
    vUv = uv;
    vAtlasUv0 = aInstanceUV.xy;
    vAtlasUv1 = aInstanceUV.zw;
    vDesignPos = designPos;
    vColor = aInstanceColor;
    vBlurUv = aInstanceEffects.yz / max(size, vec2(1.0)) * (aInstanceUV.zw - aInstanceUV.xy);
    vGlow = aInstanceEffects.w;
    vClip = aInstanceClip;
  }
`;

export const GPU_TEXT_INSTANCED_FRAG = /* glsl */ `
  uniform sampler2D uAtlas;

  varying vec2 vUv;
  varying vec2 vAtlasUv0;
  varying vec2 vAtlasUv1;
  varying vec2 vDesignPos;
  varying vec4 vColor;
  varying vec2 vBlurUv;
  varying float vGlow;
  varying vec4 vClip;

  float sampleAtlasAlpha(vec2 uvCoord) {
    // Keep sampling strictly inside tile UV rect to prevent bleeding
    vec2 clamped = clamp(uvCoord, vAtlasUv0, vAtlasUv1);
    return texture2D(uAtlas, clamped).a;
  }

  void main() {
    // Clip rect in design space
    if (
      vDesignPos.x < vClip.x ||
      vDesignPos.x > vClip.z ||
      vDesignPos.y < vClip.y ||
      vDesignPos.y > vClip.w
    ) {
      discard;
    }

    vec2 atlasUv = mix(vAtlasUv0, vAtlasUv1, vUv);
    float blurMag = length(vBlurUv);
    float alpha = 0.0;

    if (blurMag > 0.00025) {
      // 7-tap directional motion blur along motion vector
      float wSum = 0.0;
      for (int i = -3; i <= 3; i++) {
        float t = float(i) / 3.0;
        float w = 1.0 - abs(t) * 0.45;
        vec2 sampleUv = atlasUv + vBlurUv * t * 0.5;
        // Fade samples outside tile rectangle
        float inside = step(vAtlasUv0.x, sampleUv.x) * step(sampleUv.x, vAtlasUv1.x) *
                       step(vAtlasUv0.y, sampleUv.y) * step(sampleUv.y, vAtlasUv1.y);
        alpha += texture2D(uAtlas, clamp(sampleUv, vAtlasUv0, vAtlasUv1)).a * w * inside;
        wSum += w;
      }
      alpha /= max(wSum, 1e-4);
    } else {
      alpha = sampleAtlasAlpha(atlasUv);
    }

    float outAlpha = alpha * vColor.a;
    if (outAlpha < 0.002) discard;

    // Optional HDR glow boost for display emphasis before ACES tone mapping
    vec3 rgb = vColor.rgb * (1.0 + vGlow * 0.85);
    gl_FragColor = vec4(rgb, outAlpha);
  }
`;
