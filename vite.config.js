import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// GitHub Pages serve o site em https://bdsromulo.github.io/Sonar-AJU/ (base '/Sonar-AJU/').
// O aplicativo desktop Electron carrega o bundle local via file:// (base './').
export default defineConfig({
  base: process.env.SONAR_DESKTOP_BUILD ? './' : '/Sonar-AJU/',
  plugins: [
    react(),
    tailwindcss()
  ]
});
