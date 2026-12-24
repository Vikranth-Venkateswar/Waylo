/**
 * The one place the MapLibre library is loaded from outside a component.
 *
 * The package ships two builds: `import` resolves to its ES module build and
 * `require()` to its CommonJS build. Loading both registers its native views
 * twice, which throws "Tried to register two views with the same name" and
 * crashes the app. Everything therefore uses `import` (like MapLibreCanvas),
 * and code that must load lazily requires this file instead of the package.
 */
import * as MapLibreLib from '@maplibre/maplibre-react-native';

export default MapLibreLib;
