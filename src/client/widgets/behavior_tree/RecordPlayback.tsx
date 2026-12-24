// The behavior tree inspector's rosbags (behavior_tree.ts): recording its log
// and playing one back in the widget. Their parts are the Rosbags widget's
// (../rosbags).

import { Modal } from '../../dialogs.tsx';
import { CloseIcon } from '../../icons.tsx';
import { optionsSummary } from '../rosbags/model.ts';
import { FALLBACK_CAPABILITIES } from '../rosbags/options.ts';
import { BagPathField, PlaybackControls, RecordOptionsFields } from '../rosbags/parts.tsx';
import { RECORDING_HINT, useTreeRecording, type TreePlayback, type TreeRecordingProps } from './behavior_tree.ts';

export function RecordDialog(props: TreeRecordingProps) {
  const { topic, onClose } = props;
  const { path, setPath, options, setOptions, starting, error, ready, start } = useTreeRecording(props);
  return (
    <Modal title="Record the tree’s log" onClose={onClose} wide>
      <form
        className="modal-body bag-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <p className="dialog-message">
          A rosbag of <code>{topic}</code>, {RECORDING_HINT}
        </p>
        <BagPathField path={path} onChange={setPath} error={error} />
        <details className="bag-advanced">
          <summary>
            Advanced <span className="bag-advanced-summary">{optionsSummary(options, FALLBACK_CAPABILITIES.defaultStorage)}</span>
          </summary>
          <RecordOptionsFields options={options} capabilities={null} onChange={setOptions} />
        </details>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!ready}>
            {starting ? 'Starting…' : 'Record'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PlaybackBar({ playback, onClose }: { playback: TreePlayback; onClose: () => void }) {
  return (
    <PlaybackControls className="bt-playback" {...playback}>
      <button type="button" className="icon-button" title="Back to the live log" aria-label="Back to the live log" onClick={onClose}>
        <CloseIcon width={16} height={16} />
      </button>
    </PlaybackControls>
  );
}
