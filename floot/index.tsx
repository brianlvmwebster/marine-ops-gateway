import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import {
  HelmetProvider,
} from "react-helmet-async"



import {initializeWorkspaceAppearance} from './helpers/workspaceAppearance';
if(['staging','production'].includes(import.meta.env.VITE_APP_ENV))initializeWorkspaceAppearance();

const container = document.getElementById("root") as HTMLDivElement;
createRoot(container).render(<HelmetProvider><App /></HelmetProvider>);
    