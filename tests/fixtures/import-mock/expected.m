classdef annotated < matlab.apps.AppBase

    % Properties that correspond to app components
    properties (Access = public)
        UIFigure         % matlab.ui.Figure
        TabGroup         % matlab.ui.container.TabGroup
        ShowTab          % matlab.ui.container.Tab
        SideBar          % matlab.ui.control.Label
        ParamsPanel      % matlab.ui.container.Panel
        RunButton        % matlab.ui.control.Button
        SampleField      % matlab.ui.control.TextEditField
        ThresholdField   % matlab.ui.control.NumericEditField
        ViewSlider       % matlab.ui.control.Slider
        ViewAxes         % matlab.ui.control.UIAxes
        LogArea          % matlab.ui.control.TextArea
        CalTab           % matlab.ui.container.Tab
        Panel            % matlab.ui.container.Panel
        Label            % matlab.ui.control.Label
        Label_2          % matlab.ui.control.Label
        Label_3          % matlab.ui.control.Label
        SourceDropDown   % matlab.ui.control.DropDown
        MethodGroup      % matlab.ui.container.ButtonGroup
        RadioButton      % matlab.ui.control.RadioButton
        RadioButton_2    % matlab.ui.control.RadioButton
        RadioButton_3    % matlab.ui.control.RadioButton
        CalCheckBox      % matlab.ui.control.CheckBox
        CalButton        % matlab.ui.control.Button
    end

    methods (Access = private)

        % Code that executes after component creation
        function startupFcn(app)
        end

        % Close function
        function UIFigureCloseRequest(app, event)
            delete(app)
        end
    end

    % App initialization and construction
    methods (Access = private)

        % Create UIFigure and components
        function createComponents(app)

            % Create UIFigure and hide until all components are created
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 1100 780];
            app.UIFigure.Name = 'annotated';

            % Create TabGroup
            app.TabGroup = uitabgroup(app.UIFigure);
            app.TabGroup.Position = [1 1 1100 780];

            % Create Tab
            app.ShowTab = uitab(app.TabGroup);
            app.ShowTab.Title = '显示';

            % Create Label
            app.SideBar = uilabel(app.UIFigure);
            app.SideBar.Position = [-55 501 120 260];
            app.SideBar.Text = '侧栏';

            % Create Panel
            app.ParamsPanel = uipanel(app.ShowTab);
            app.ParamsPanel.Position = [31 531 300 210];
            app.ParamsPanel.Title = '参数';

            % Create Button
            app.RunButton = uibutton(app.ParamsPanel);
            app.RunButton.Position = [22 150 100 26];
            app.RunButton.Text = '运行';

            % Create EditField
            app.SampleField = uieditfield(app.ParamsPanel);
            app.SampleField.Position = [22 112 140 22];
            app.SampleField.Value = '试样 1';

            % Create EditField
            app.ThresholdField = uieditfield(app.ParamsPanel, 'numeric');
            app.ThresholdField.Position = [22 78 140 22];
            app.ThresholdField.Value = 3.5;

            % Create Slider
            app.ViewSlider = uislider(app.ShowTab);
            app.ViewSlider.Position = [361 711 160 3];
            app.ViewSlider.Value = 50;

            % Create UIAxes
            app.ViewAxes = uiaxes(app.ShowTab);
            app.ViewAxes.Position = [377 382 391 294];

            % Create TextArea
            app.LogArea = uitextarea(app.ShowTab);
            app.LogArea.Position = [821 561 240 180];
            app.LogArea.Value = {'就绪', '测量结束'};

            % Create Tab
            app.CalTab = uitab(app.TabGroup);
            app.CalTab.Title = '标定';

            % Create Panel
            app.Panel = uipanel(app.CalTab);
            app.Panel.Position = [351 321 380 420];
            app.Panel.Title = '';
            app.Panel.BorderType = 'none';
            app.Panel.Scrollable = 'on';

            % Create Label
            app.Label = uilabel(app.Panel);
            app.Label.Position = [23 381 60 22];
            app.Label.Text = '通道 A';

            % Create Label
            app.Label_2 = uilabel(app.Panel);
            app.Label_2.Position = [93 381 60 22];
            app.Label_2.Text = '通道 B';

            % Create Label
            app.Label_3 = uilabel(app.Panel);
            app.Label_3.Position = [163 381 60 22];
            app.Label_3.Text = '通道 C';

            % Create DropDown
            app.SourceDropDown = uidropdown(app.Panel);
            app.SourceDropDown.Position = [23 331 140 22];
            app.SourceDropDown.Items = {'自动', '手动', '调试'};
            app.SourceDropDown.Value = '自动';

            % Create ButtonGroup
            app.MethodGroup = uibuttongroup(app.Panel);
            app.MethodGroup.Position = [21 219 114 86];
            app.MethodGroup.Title = '';
            app.MethodGroup.BorderType = 'none';

            % Create RadioButton
            app.RadioButton = uiradiobutton(app.MethodGroup);
            app.RadioButton.Position = [6 66 110 22];
            app.RadioButton.Text = '手动';
            app.RadioButton.Value = true;

            % Create RadioButton
            app.RadioButton_2 = uiradiobutton(app.MethodGroup);
            app.RadioButton_2.Position = [6 36 110 22];
            app.RadioButton_2.Text = '自动';
            app.RadioButton_2.Value = false;

            % Create RadioButton
            app.RadioButton_3 = uiradiobutton(app.MethodGroup);
            app.RadioButton_3.Position = [6 6 110 22];
            app.RadioButton_3.Text = '调试';
            app.RadioButton_3.Value = false;

            % Create CheckBox
            app.CalCheckBox = uicheckbox(app.Panel);
            app.CalCheckBox.Position = [23 171 110 22];
            app.CalCheckBox.Text = '标定完成';
            app.CalCheckBox.Value = true;

            % Create Button
            app.CalButton = uibutton(app.CalTab);
            app.CalButton.Position = [751 715 110 26];
            app.CalButton.Text = '开始标定';

            % Show the figure after all components are created
            app.UIFigure.Visible = 'on';
        end
    end

    methods (Access = public)

        % Construct app
        function app = annotated

            % Create and configure components
            createComponents(app)

            % Register the app with App Designer
            registerApp(app, app.UIFigure)

            if nargout == 0
                clear app
            end
        end

        % Code that executes before app deletion
        function delete(app)

            % Delete UIFigure when app is deleted
            delete(app.UIFigure)
        end
    end
end
