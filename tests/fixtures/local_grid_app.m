classdef local_grid_app < matlab.apps.AppBase
    % Grid idiom in miniature: local containers, a nested grid, a tab
    % group, a button group, fit and 1x, a RowHeight overlay, a rebind,
    % an unassigned creation, and an unresolved parent.

    properties (Access = public)
        UIFigure
    end

    methods (Access = public)

        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 400 300];

            tabs = uitabgroup(app.UIFigure);
            tabs.Position = [10 10 380 280];
            mainTab = uitab(tabs, 'Title', 'Main');
            otherTab = uitab(tabs, 'Title', 'Other');

            gMain = uigridlayout(mainTab, [3 2]);
            gMain.RowHeight = missingHeights;
            gMain.RowHeight = {25, '1x'};
            gMain.ColumnWidth = {'fit', '1x'};
            gMain.Padding = 8;
            gMain.RowSpacing = 6;
            gMain.ColumnSpacing = 4;

            titleLbl = uilabel(gMain, 'Text', 'Title');
            titleLbl.Layout.Row = 1;
            titleLbl.Layout.Column = [1 2];

            valueField = uieditfield(gMain, 'numeric', 'Value', 3);
            valueField.Layout.Row = 2;
            valueField.Layout.Column = 1;

            choice = uidropdown(gMain, 'Items', {'a', 'b'}, 'Value', 'a');
            choice.Layout.Row = 2;
            choice.Layout.Column = 2;

            gInner = uigridlayout(gMain, [1 2], 'Padding', 0);
            gInner.Layout.Row = 3;
            gInner.Layout.Column = [1 2];
            innerBtn = uibutton(gInner, 'Text', 'Go');
            innerBtn.Layout.Row = 1;
            innerBtn.Layout.Column = 1;

            grp = uibuttongroup(gInner, 'Title', 'Mode');
            grp.Layout.Row = 1;
            grp.Layout.Column = 2;
            modeA = uiradiobutton(grp, 'Text', 'A');
            modeA.Position = [10 10 80 22];

            gMain = uigridlayout(otherTab, [1 1]);
            rebound = uilabel(gMain, 'Text', 'Rebound');
            rebound.Layout.Row = 1;
            rebound.Layout.Column = 1;
            exprBtn = uibutton(gMain, 'Text', someLabel);
            exprBtn.Layout.Row = 1;
            exprBtn.Layout.Column = 1;

            uibutton(gMain, 'Text', 'Loose');
            orphan = uilabel(missingParent, 'Text', 'No');

            if true
                gMain = uigridlayout(otherTab, [2 2]);
            end
            still = uilabel(gMain, 'Text', 'Still');
            still.Layout.Row = 1;
            still.Layout.Column = 1;
        end
    end
end
