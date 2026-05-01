# Edge Projection Pro: Technical 3D Editor

Edge Projection Pro is a high-precision CAD-inspired web application for technical 3D geometry visualization and edge projection. Built on top of the `three-edge-projection` library, it provides a professional environment for designing and exporting technical documentation directly from 3D models.

## 🚀 Key Features

- **Technical CAD Interface**: A highly condensed, grid-based sidebar optimized for professional workflows.
- **Deterministic Multi-Axis Rotation**: Precise 90° rotations on X, Y, and Z axes for architectural and mechanical alignment.
- **Orthographic View Suite**: Instant snap-to-view controls (Top, Bottom, Front, Back, Left, Right).
- **High-Precision Edge Projection**: Real-time calculation of visible and hidden edges using advanced BVH acceleration.
- **Multi-Algorithm Support**: Native support for XZ (Top), XY (Front), and ZY (Side) projection planes.
- **SVG Export**: Direct export of projected geometry for use in manufacturing and technical documentation.
- **Portable Build**: Fully relative asset paths allowing for hosting in any subdirectory or offline use.

## 🛠 Tech Stack

- **Core Engine**: [Three.js](https://threejs.org/)
- **UI Framework**: Vanilla JS + CSS (Custom CAD System)
- **Icons**: [Lucide](https://lucide.dev/)
- **Build Tool**: [Vite](https://vitejs.dev/)

## 📦 Installation & Development

1. **Clone the repository**:
   ```bash
   git clone https://github.com/YourUsername/edge-editor.git
   cd edge-editor
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Start development server**:
   ```bash
   npm run dev
   ```

4. **Build for production**:
   ```bash
   npm run build
   ```

## 📐 Usage

- **Open File**: Use the folder icon to load a `.glb` or `.gltf` model.
- **Transform**: Use `W` (Translate), `E` (Rotate), and `R` (Scale) for model adjustment.
- **Rotate 90°**: Use the axis-specific rotation buttons in the sidebar for technical alignment.
- **Project**: Select an algorithm axis (XZ, XY, ZY) and view the calculated edges in the viewport.
- **Export**: Use the download button to generate an SVG of the current projection.

## 📄 License

MIT License - Copyright (c) 2024
