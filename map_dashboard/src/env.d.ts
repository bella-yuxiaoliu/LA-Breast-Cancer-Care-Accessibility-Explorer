/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

declare module 'proj4' {
  interface Converter {
    forward(coords: [number, number]): [number, number];
    inverse(coords: [number, number]): [number, number];
  }
  interface Proj4Static {
    (fromProjection: string, toProjection?: string): Converter;
    WGS84: string;
  }
  const proj4: Proj4Static;
  export default proj4;
}
