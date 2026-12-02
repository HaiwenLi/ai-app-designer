classdef auto_grid_app < matlab.apps.AppBase
    % Auto-placement: an all-auto grid, a mixed grid, a grid that grows,
    % a tab group in a grid, a Position on a grid child, and a non-literal
    % Layout that stays unplaced.

    properties (Access = public)
        UIFigure
    end

    methods (Access = public)

        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 640 480];

            gAuto = uigridlayout(app.UIFigure, [2 2]);
            gAuto.Position = [20 260 200 180];
            gAuto.RowHeight = {40, 40};
            gAuto.ColumnWidth = {80, 80};
            gAuto.Padding = 0;
            gAuto.RowSpacing = 0;
            gAuto.ColumnSpacing = 0;
            autoA = uilabel(gAuto, 'Text', 'A');
            autoB = uilabel(gAuto, 'Text', 'B');
            autoC = uilabel(gAuto, 'Text', 'C');
            autoD = uilabel(gAuto, 'Text', 'D');

            gMix = uigridlayout(app.UIFigure, [2 2]);
            gMix.Position = [240 260 200 140];
            gMix.RowHeight = {30, 30};
            gMix.ColumnWidth = {50, 50};
            gMix.Padding = 0;
            gMix.RowSpacing = 0;
            gMix.ColumnSpacing = 0;
            mixSpan = uilabel(gMix, 'Text', 'Span');
            mixSpan.Layout.Row = 1;
            mixSpan.Layout.Column = [1 2];
            mixA = uilabel(gMix, 'Text', 'M1');
            mixB = uilabel(gMix, 'Text', 'M2');

            gGrow = uigridlayout(app.UIFigure, [1 2]);
            gGrow.Position = [460 300 160 100];
            gGrow.ColumnWidth = {40, 40};
            gGrow.Padding = 0;
            gGrow.RowSpacing = 0;
            gGrow.ColumnSpacing = 0;
            growA = uilabel(gGrow, 'Text', 'G1');
            growB = uilabel(gGrow, 'Text', 'G2');
            growC = uilabel(gGrow, 'Text', 'G3');

            gTabs = uigridlayout(app.UIFigure, [1 1]);
            gTabs.Position = [20 20 240 220];
            tg = uitabgroup(gTabs);
            mainTab = uitab(tg, 'Title', 'Main');
            tabLabel = uilabel(mainTab, 'Text', 'Inside');
            tabLabel.Position = [10 10 80 22];

            gPos = uigridlayout(app.UIFigure, [1 1]);
            gPos.Position = [280 40 160 120];
            gPos.RowHeight = {80};
            gPos.ColumnWidth = {100};
            gPos.Padding = 0;
            posChild = uilabel(gPos, 'Text', 'Pos');
            posChild.Position = [5 6 70 18];

            gHeld = uigridlayout(app.UIFigure, [1 1]);
            gHeld.Position = [460 40 150 100];
            held = uilabel(gHeld, 'Text', 'Held');
            held.Layout.Row = someRow;
        end
    end
end
