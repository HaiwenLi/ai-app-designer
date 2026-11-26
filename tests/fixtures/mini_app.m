classdef mini_app < matlab.apps.AppBase
    %MINI_APP  A small synthetic app, for the reader to be tested against.
    %
    %   The file is never run. It holds, on purpose, every shape the reader
    %   of an app class has to survive:
    %
    %     a uifigure, a uigridlayout root, a uipanel, a uitabgroup with
    %     two uitabs, and ten controls of ten different kinds;
    %     a property that is assigned three times in a row;
    %     property lines with an unusual indentation, four spaces and none;
    %     a control that a grid places with a span, [1 2];
    %     a value that is not a literal, on a control that does exist;
    %     a statement over two lines that the tool does not own;
    %     a callback binding;
    %     an axes title;
    %     a private methods block with one empty callback method.
    %
    %   The expected counts are in tests\fixtures\mini_app_expected.m, so
    %   that the fixture and the test change together.

    properties (Access = public)
        UIFigure
        GridLayout
        TabGroup
        InfoPanel
        Tab1
        Tab2
        TagLabel
        StartButton
        NotesArea
        Axes
        NameEdit
        TypeDrop
        CheckBox
        ListBox
    end

    methods (Access = public)

        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 800 600];
            app.GridLayout = uigridlayout(app.UIFigure);
            app.GridLayout.RowHeight = {'1x', '1x'};
            app.GridLayout.ColumnWidth = {'1x'};
            app.TabGroup = uitabgroup(app.GridLayout);
            app.TabGroup.Layout.Row = 1;
            app.TabGroup.Layout.Column = 1;
            app.InfoPanel = uipanel(app.GridLayout);
            app.InfoPanel.Layout.Row = 2;
            app.InfoPanel.Layout.Column = 1;
            app.Tab1 = uitab(app.TabGroup);
            app.Tab1.Title = 'Main';
            app.Tab2 = uitab(app.TabGroup);
            app.Tab2.Title = 'More';
            app.TagLabel = uilabel(app.GridLayout);
            app.TagLabel.Text = 'Tag';
            app.TagLabel.FontSize = 13;
            app.TagLabel.Visible = 'off';
            app.TagLabel.Layout.Row = [1 2];
            app.TagLabel.HorizontalAlignment = 'left';
            app.TagLabel.HorizontalAlignment = 'left';
            app.TagLabel.HorizontalAlignment = 'left';
            app.StartButton = uibutton(app.Tab1);
            app.StartButton.Text = 'Start';
    app.StartButton.FontSize = 13;
            app.StartButton.ButtonPushedFcn = createCallbackFcn(app, @StartButtonButtonPushedFcn, true);
            app.NotesArea = uitextarea(app.Tab1);
            app.NotesArea.Value = {'first line', 'second line'};
app.NotesArea.FontSize = 12;
            app.Axes = uiaxes(app.Tab1);
            app.Axes.Position = [220 420 300 200];
            app.NameEdit = uieditfield(app.Tab1);
            app.NameEdit.Value = 'name';
            app.TypeDrop = uidropdown(app.Tab1);
            app.TypeDrop.Items = {'one', 'two'};
            app.CheckBox = uicheckbox(app.Tab1);
            app.CheckBox.Text = 'Check';
            app.InfoPanel.Title = 'Info';
            app.ListBox = uilistbox(app.Tab1);
            app.ListBox.Items = {'alpha', 'beta'};
            app.TagLabel.Icon = someIconPath;
            splashText = sprintf(['Loading the data, ', ...
                'please wait']);
            title(app.Axes, 'Plot');
        end

    end

    methods (Access = private)

        function StartButtonButtonPushedFcn(app, event)
        end

    end
end
