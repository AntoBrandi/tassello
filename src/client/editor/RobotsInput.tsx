// A selection of robots ('*', '#tag', ids, 'local'), as chips: all, those of
// a tag, some, this server

import { ALL_ROBOTS, LOCAL_ROBOT, selectionLabel } from '../../shared/robots.ts';
import { CloseIcon } from '../icons.tsx';
import { useRobotList } from '../robots.ts';

export function RobotsInput({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const { robots } = useRobotList();
  const tags = [...new Set(robots.flatMap((robot) => robot.tags))].sort();
  const choices = [ALL_ROBOTS, ...tags.map((tag) => `#${tag}`), ...robots.map((robot) => robot.id), LOCAL_ROBOT].filter(
    (choice) => !value.includes(choice),
  );
  return (
    <div className="robots-input">
      <div className="robots-chips">
        {value.length === 0 && <span className="field-help">No robots</span>}
        {value.map((item) => (
          <span key={item} className="robot-chip">
            {selectionLabel([item], robots)}
            <button
              type="button"
              aria-label={`Remove ${item}`}
              onClick={() => onChange(value.filter((other) => other !== item))}
            >
              <CloseIcon width={12} height={12} />
            </button>
          </span>
        ))}
      </div>
      {choices.length > 0 && (
        <select aria-label="Add robots" value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">Add…</option>
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {selectionLabel([choice], robots)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
