classdef tabs_app < matlab.apps.AppBase
    %TABS_APP  A small app with a tab group of two tabs, for the tests of tabs.
    properties (Access = public)
        UIFigure
        TabGroup
        First
        Second
        OnFirst
        OnSecond
    end
    methods (Access = public)
        function createComponents(app)
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 500 300];
            app.TabGroup = uitabgroup(app.UIFigure);
            app.TabGroup.Position = [20 20 460 260];
            app.First = uitab(app.TabGroup);
            app.First.Title = '第一个';
            app.Second = uitab(app.TabGroup);
            app.Second.Title = '第二个';
            app.OnFirst = uibutton(app.First);
            app.OnFirst.Position = [40 40 100 22];
            app.OnFirst.Text = '一';
            app.OnSecond = uibutton(app.Second);
            app.OnSecond.Position = [200 120 100 22];
            app.OnSecond.Text = '二';
        end
    end
end
