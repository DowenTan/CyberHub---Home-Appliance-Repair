import { registerRootComponent } from 'expo';
import { createElement } from 'react';
import { missingNativeViews, NativeBuildRequired } from './src/NativeBuildGate';

// Check the installed binary before loading screens that need native views.
const missing = missingNativeViews();
const Root = missing.length
  ? () => createElement(NativeBuildRequired, { missing })
  : require('./App').default;
registerRootComponent(Root);
