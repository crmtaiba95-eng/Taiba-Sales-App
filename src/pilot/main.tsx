import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '../erp/erp.css';
import './pilot.css';
import {PilotApp} from './PilotApp';
createRoot(document.getElementById('root')!).render(<StrictMode><PilotApp/></StrictMode>);
