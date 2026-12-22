import * as T from 'three';

const NOISE = /* glsl */ `
float h3(vec3 p){p=fract(p*.3183099+vec3(.71,.113,.419));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}`;

/** Wool felt: mottled fibres, a soft lit edge, and points marked "not fuzzy" stay smooth and shiny. */
export function feltMaterial(o: T.MeshStandardMaterialParameters = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...o });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float fuzz;varying float vFuzz;varying vec3 vObj;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFuzz=fuzz;vObj=position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vFuzz;varying vec3 vObj;${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float fA=vn(vObj*vec3(46.,60.,46.)),fB=vn(vObj*vec3(120.,95.,120.)+7.);
        diffuseColor.rgb*=1.+((fA-.5)*.22+(fB-.5)*.22)*vFuzz;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor=mix(.18,1.,vFuzz);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal=normalize(normal+(vec3(fA,fB,fract(fA*7.))-.5)*.42*vFuzz);',
      )
      .replace(
        '#include <opaque_fragment>',
        `float rim=pow(1.-saturate(dot(normalize(vNormal),normalize(vViewPosition))),2.2);
        outgoingLight+=(diffuseColor.rgb*.75+.12)*rim*vFuzz*.8;
        #include <opaque_fragment>`,
      );
  };
  return m;
}
