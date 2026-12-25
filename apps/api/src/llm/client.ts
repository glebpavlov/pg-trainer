import { config } from '../config.js';
import { GeminiClient } from './geminiClient.js';

export const geminiClient = new GeminiClient(config.gemini);
