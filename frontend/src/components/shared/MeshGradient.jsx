import React from 'react';
import { motion } from 'framer-motion';

/**
 * MeshGradient
 * Pure CSS animated mesh gradient background. Lighter than 3D — use everywhere.
 */
export function MeshGradient({ className = '' }) {
  return (
    <div className={`pointer-events-none absolute inset-0 -z-10 overflow-hidden ${className}`} aria-hidden>
      <div className="absolute inset-0 bg-mesh" />
      <motion.div
        className="absolute -top-40 -left-40 size-[600px] rounded-full bg-primary/30 blur-[120px]"
        animate={{ x: [0, 60, 0], y: [0, 40, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute -bottom-40 -right-40 size-[600px] rounded-full bg-accent/30 blur-[120px]"
        animate={{ x: [0, -60, 0], y: [0, -40, 0] }}
        transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute top-1/3 right-1/4 size-[400px] rounded-full bg-pink-500/20 blur-[100px]"
        animate={{ x: [0, 30, -30, 0], y: [0, -20, 20, 0] }}
        transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
      />
    </div>
  );
}
