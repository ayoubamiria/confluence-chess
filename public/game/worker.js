import { chooseMove, experiment } from './ai.js';

self.onmessage = ({ data }) => {
  try {
    if (data.experiment) {
      experiment(data.experiment, row => self.postMessage({ row }));
      self.postMessage({ done: true });
    } else {
      self.postMessage(chooseMove(data.position, data.agent));
    }
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
