import type { Muya } from '../../../muya';
import type { IDiagramMeta, IDiagramState } from '../../../state/types';
import type { TBlockPath } from '../../types';
import logger from '../../../utils/logger';
import { loadLanguage } from '../../../utils/prism';
import Parent from '../../base/parent';
import { ScrollPage } from '../../scrollPage';

const debug = logger('diagram:');

class DiagramBlock extends Parent {
    public meta: IDiagramMeta;
    static override blockName = 'diagram';

    // Set only by explicit edit intent (preview toolbar's edit button, or the
    // fence / language flows that create a diagram under the caret). Consumed
    // by the next focus-driven activation.
    private _sourceEditRequested = false;

    static create(muya: Muya, state: IDiagramState) {
        const diagramBlock = new DiagramBlock(muya, state);
        const { lang } = state.meta;
        const diagramPreview = ScrollPage.loadBlock('diagram-preview').create(
            muya,
            state,
        );
        const diagramContainer = ScrollPage.loadBlock('diagram-container').create(
            muya,
            state,
        );

        diagramBlock.appendAttachment(diagramPreview);
        diagramBlock.append(diagramContainer);

        !!lang
        && loadLanguage(lang)
            .then((infoList) => {
                if (!Array.isArray(infoList))
                    return;
                const needRender = infoList.some(
                    ({ status }) => status === 'loaded' || status === 'cached',
                );
                if (needRender)
                    diagramBlock.lastContentInDescendant()?.update();
            })
            .catch((err) => {
                debug.warn(err);
            });

        return diagramBlock;
    }

    override get path() {
        const { path: pPath } = this.parent!;
        const offset = this.parent!.offset(this);

        return [...pPath, offset];
    }

    constructor(muya: Muya, { meta }: IDiagramState) {
        super(muya);
        this.tagName = 'figure';
        this.meta = meta;
        this.classList = ['mu-diagram-block'];
        this.createDomNode();
    }

    /**
     * Ask to reveal the source code when the caret next lands in the diagram
     * code block. This is the only path to the source view: focus arriving in
     * the hidden code through keyboard navigation, undo/redo, search or
     * selection must keep the canvas visible.
     */
    public requestSourceEdit() {
        if (!this.muya.isReadOnly)
            this._sourceEditRequested = true;
    }

    // Both accessors must be overridden together: defining only the setter on
    // the subclass prototype would shadow Parent's getter and make `active`
    // read as `undefined` (the preview toolbar checks it).
    public override get active(): boolean {
        return super.active;
    }

    public override set active(value: boolean) {
        if (!value) {
            this._sourceEditRequested = false;
            super.active = false;
            return;
        }

        // Keep the canvas visible unless the user explicitly asked to edit.
        if (!this._sourceEditRequested || this.muya.isReadOnly)
            return;

        this._sourceEditRequested = false;
        super.active = true;
    }

    queryBlock(path: TBlockPath) {
        return path.length && path[0] === 'text'
            ? this.firstContentInDescendant()
            : this;
    }

    override getState(): IDiagramState {
        const { meta } = this;
        const text = this.firstContentInDescendant()?.text;

        if (text == null)
            throw new Error('text is null when getState in diagram block.');

        return {
            name: 'diagram',
            text,
            meta,
        };
    }
}

export default DiagramBlock;
