import { registerRootComponent } from 'expo';

// Defines the background location task at module scope (must load before any component).
import './src/tracking/task';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
