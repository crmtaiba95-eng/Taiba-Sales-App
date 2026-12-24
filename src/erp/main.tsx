import {createRoot} from 'react-dom/client';
import {StrictMode} from 'react';
import {ErpPreview} from './ErpPreview';
import './erp.css';
createRoot(document.getElementById('root')!).render(<StrictMode><ErpPreview/></StrictMode>);
