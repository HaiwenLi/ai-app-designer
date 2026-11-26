classdef tall_app < matlab.apps.AppBase
    %TALL_APP  An app taller than the canvas viewport, for the scroll tests.
    %
    %   The file is never run. Its figure is 600 by 1000 pixels and its
    %   controls sit directly in the figure at explicit pixel Positions -
    %   no grid, no tabs, no panel - so that where a control is DRAWN can
    %   be compared with where the rect table assumes it is:
    %
    %     TopLabel     a label at the very top of the figure
    %     TopButton    a button near the top, its bottom edge 930 px up
    %     TopEdit      a text field beside that button
    %     LowerButton  a button in the lower middle
    %
    %   It is not a test file and needs no _expected file.

    properties (Access = public)
        UIFigure
        TopLabel
        TopButton
        TopEdit
        LowerButton
    end

    methods (Access = public)

        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 600 1000];
            app.TopLabel = uilabel(app.UIFigure);
            app.TopLabel.Text = 'Tall app';
            app.TopLabel.Position = [20 965 300 22];
            app.TopButton = uibutton(app.UIFigure);
            app.TopButton.Text = 'Top';
            app.TopButton.Position = [20 930 120 30];
            app.TopEdit = uieditfield(app.UIFigure);
            app.TopEdit.Value = 'top';
            app.TopEdit.Position = [160 930 200 30];
            app.LowerButton = uibutton(app.UIFigure);
            app.LowerButton.Text = 'Lower';
            app.LowerButton.Position = [20 380 120 30];
        end

    end
end
