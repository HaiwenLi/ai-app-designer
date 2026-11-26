classdef canvas_app < matlab.apps.AppBase
    %CANVAS_APP  A small app with every control placed in pixels, for the canvas tests.
    properties (Access = public)
        UIFigure
        Panel
        Big
        Small
        A
        B
        C
    end
    methods (Access = public)
        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 600 400];
            app.Panel = uipanel(app.UIFigure);
            app.Panel.Position = [20 20 300 200];
            app.Panel.Title = 'Box';
            app.Big = uilabel(app.UIFigure);
            app.Big.Position = [100 200 200 100];
            app.Big.Text = 'big';
            app.Small = uilabel(app.UIFigure);
            app.Small.Position = [150 230 60 22];
            app.Small.Text = 'small';
            app.A = uibutton(app.UIFigure);
            app.A.Position = [350 300 80 22];
            app.A.Text = 'A';
            app.B = uibutton(app.UIFigure);
            app.B.Position = [350 250 80 22];
            app.B.Text = 'B';
            app.C = uibutton(app.Panel);
            app.C.Position = [10 10 80 22];
            app.C.Text = 'C';
        end
    end
end
