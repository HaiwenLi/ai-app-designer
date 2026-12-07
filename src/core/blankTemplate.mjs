// The skeleton App Designer template a New file starts from (Task 38, the shelved design's
// 7.7): no node: import, no DOM - the page and the tests import it the way they import the
// other modules of src/core. The template has one deliberate difference from what App
// Designer exports: no grid layout, so that every control the owner later drops is
// pixel-placed and draggable. The figure is [100 100 640 480], which fits the designer's
// viewport without scrolling.

/**
 * TEXT = blankAppTemplate(CLASSNAME) answers the template text with CLASSNAME in the classdef
 * line and in the constructor. The lines end with CRLF and the text ends with a final newline,
 * the way App Designer itself exports a file.
 */
import { MATLAB_KEYWORDS } from './callbackMethodName.mjs';

export function blankAppTemplate(className) {
    return [
        `classdef ${className} < matlab.apps.AppBase`,
        '',
        '    % Properties that correspond to app components',
        '    properties (Access = public)',
        '        UIFigure   % matlab.ui.Figure',
        '    end',
        '',
        '    methods (Access = private)',
        '',
        '        % Code that executes after component creation',
        '        function startupFcn(app)',
        '        end',
        '',
        '        % Close function',
        '        function UIFigureCloseRequest(app, event)',
        '            delete(app)',
        '        end',
        '    end',
        '',
        '    % App initialization and construction',
        '    methods (Access = private)',
        '',
        '        % Create UIFigure and components',
        '        function createComponents(app)',
        '',
        '            % Create UIFigure and hide until all components are created',
        "            app.UIFigure = uifigure('Visible', 'off');",
        '            app.UIFigure.Position = [100 100 640 480];',
        "            app.UIFigure.Name = 'MATLAB App';",
        '',
        '            % Show the figure after all components are created',
        "            app.UIFigure.Visible = 'on';",
        '        end',
        '    end',
        '',
        '    methods (Access = public)',
        '',
        '        % Construct app',
        `        function app = ${className}`,
        '',
        '            % Create and configure components',
        '            createComponents(app)',
        '',
        '            % Register the app with App Designer',
        '            registerApp(app, app.UIFigure)',
        '',
        '            if nargout == 0',
        '                clear app',
        '            end',
        '        end',
        '',
        '        % Code that executes before app deletion',
        '        function delete(app)',
        '',
        '            % Delete UIFigure when app is deleted',
        '            delete(app.UIFigure)',
        '        end',
        '    end',
        'end',
        '',
    ].join('\r\n');
}

/**
 * BYTES = blankAppBytes(CLASSNAME) answers the template as the page builds them: the UTF-8
 * encoding of the text, without a byte-order mark, with the final newline the text carries.
 */
export function blankAppBytes(className) {
    return new TextEncoder().encode(blankAppTemplate(className));
}

/**
 * OK = classNameIsLegal(BASE) answers whether BASE is the file name a New app can carry: a
 * letter first, then letters, digits and underscores - the rule the page applies before it
 * builds any bytes, so a name that is not a legal MATLAB class name never reaches the writer.
 */
export function classNameIsLegal(base) {
    if (typeof base !== 'string' || base.length === 0 || base.length > 63) return false;
    if (!isLetter(base[0])) return false;
    for (let k = 1; k < base.length; k += 1) {
        const c = base[k];
        if (!isLetter(c) && !(c >= '0' && c <= '9') && c !== '_') return false;
    }
    // a MATLAB reserved word is a classdef name no file can hold
    return !MATLAB_KEYWORDS.has(base);
}

// ===========================================================================
function isLetter(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}
